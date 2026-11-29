use editor_3d::{
    agent,
    commands::{Command, CommandGroup, Document},
    live::{self, Bridge, Operation, Session},
    mesh::Primitive,
};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpStream,
    thread,
    time::{Duration, Instant},
};
fn group(document: &Document, commands: Vec<Command>) -> CommandGroup {
    CommandGroup {
        expected_revision: document.revision,
        actor: "spoofed-user".into(),
        task_path: vec!["Test".into()],
        label: "Sichtbarer Schritt".into(),
        commands,
    }
}
fn add() -> Command {
    Command::Add {
        primitive: Primitive::Cube,
    }
}
fn edit(session: &Session, document: &Document, commands: Vec<Command>) -> Operation {
    Operation::Apply {
        scene_id: document.scene.id.clone(),
        session_id: session.id.clone().unwrap_or_default(),
        group: group(document, commands),
    }
}
fn snapshot(document: &Document) -> Value {
    serde_json::to_value(document).unwrap()
}
#[test]
fn inspect_and_live_edit_share_the_document_and_attribution() {
    let mut document = Document::default();
    let mut session = Session::default();
    session.begin("ai:codex");
    let result = session.handle(&mut document, Operation::Inspect, false);
    assert_eq!(result["revision"], 0);
    assert_eq!(result["scene_id"], document.scene.id);
    let operation = edit(&session, &document, vec![add()]);
    assert_eq!(session.handle(&mut document, operation, false)["ok"], true);
    assert_eq!(document.revision, 1);
    assert_eq!(document.history[0].actor, "ai:codex");
    assert_eq!(document.history[0].commands.len(), 1);
    assert_eq!(document.history[0].changes.len(), 1);
}
#[test]
fn stale_user_revision_and_atomic_invalid_groups_never_overwrite() {
    let mut document = Document::default();
    let mut session = Session::default();
    session.begin("ai:codex");
    let stale = edit(&session, &document, vec![add()]);
    document.apply(group(&document, vec![add()])).unwrap();
    let before = snapshot(&document);
    assert_eq!(
        session.handle(&mut document, stale, false)["code"],
        "conflict"
    );
    assert_eq!(snapshot(&document), before);
    let invalid = edit(
        &session,
        &document,
        vec![
            add(),
            Command::Remove {
                id: "missing".into(),
            },
        ],
    );
    assert_eq!(
        session.handle(&mut document, invalid, false)["code"],
        "invalid_command"
    );
    assert_eq!(snapshot(&document), before);
}
#[test]
fn pause_busy_stop_replaced_session_and_document_switch_reject_without_mutation() {
    let mut document = Document::default();
    let mut session = Session::default();
    session.begin("ai:external");
    let before = snapshot(&document);
    session.pause();
    let op = edit(&session, &document, vec![add()]);
    assert_eq!(session.handle(&mut document, op, false)["code"], "paused");
    session.resume();
    let op = edit(&session, &document, vec![add()]);
    assert_eq!(session.handle(&mut document, op, true)["code"], "busy");
    let old = edit(&session, &document, vec![add()]);
    session.stop();
    assert_eq!(session.handle(&mut document, old, false)["code"], "stopped");
    session.begin("ai:external");
    let old = edit(&session, &document, vec![add()]);
    session.begin("ai:external");
    assert_eq!(session.handle(&mut document, old, false)["code"], "stopped");
    let mut op = edit(&session, &document, vec![add()]);
    if let Operation::Apply { scene_id, .. } = &mut op {
        *scene_id = "other-scene".into();
    }
    assert_eq!(
        session.handle(&mut document, op, false)["code"],
        "scene_changed"
    );
    assert_eq!(snapshot(&document), before);
}
#[test]
fn selective_revert_preserves_other_objects_and_roundtrips_with_undo() {
    let mut document = Document::default();
    document
        .apply(group(&document, vec![add(), add()]))
        .unwrap();
    let first = document.scene.objects[0].id.clone();
    let second = document.scene.objects[1].id.clone();
    document
        .apply(group(
            &document,
            vec![Command::Rename {
                id: first.clone(),
                name: "KI".into(),
            }],
        ))
        .unwrap();
    let entry = document.history.last().unwrap().id.clone();
    let initial = document.history.last().unwrap().changes[0]
        .before
        .clone()
        .unwrap();
    document
        .apply(group(
            &document,
            vec![Command::Rename {
                id: second.clone(),
                name: "Nutzer bleibt".into(),
            }],
        ))
        .unwrap();
    document.revert_entry(&entry).unwrap();
    assert_eq!(document.scene.object(&first).unwrap(), &initial);
    assert_eq!(
        document.scene.object(&second).unwrap().name,
        "Nutzer bleibt"
    );
    assert_eq!(document.history.last().unwrap().kind, "revert");
    let bytes = serde_json::to_vec(&document).unwrap();
    let mut loaded: Document = serde_json::from_slice(&bytes).unwrap();
    loaded.validate().unwrap();
    loaded.undo().unwrap();
    assert_eq!(loaded.scene.object(&first).unwrap().name, "KI");
    assert_eq!(loaded.scene.object(&second).unwrap().name, "Nutzer bleibt");
    loaded.redo().unwrap();
    assert_eq!(loaded.scene.object(&first).unwrap(), &initial);
}
#[test]
fn selective_revert_conflicts_on_user_changes_and_keeps_all_state() {
    let mut document = Document::default();
    document.apply(group(&document, vec![add()])).unwrap();
    let id = document.scene.objects[0].id.clone();
    document
        .apply(group(
            &document,
            vec![Command::Rename {
                id: id.clone(),
                name: "KI".into(),
            }],
        ))
        .unwrap();
    let entry = document.history.last().unwrap().id.clone();
    document
        .apply(group(
            &document,
            vec![Command::Color {
                id,
                color: [1., 0., 0.],
            }],
        ))
        .unwrap();
    let before = snapshot(&document);
    assert!(document
        .revert_entry(&entry)
        .unwrap_err()
        .contains("Konflikt"));
    assert_eq!(snapshot(&document), before);
}
#[test]
fn selective_revert_add_remove_and_unknown_entry_are_safe() {
    let mut document = Document::default();
    document.apply(group(&document, vec![add()])).unwrap();
    let entry = document.history.last().unwrap().id.clone();
    let object = document.scene.objects[0].clone();
    document.revert_entry(&entry).unwrap();
    assert!(document.scene.objects.is_empty());
    document.undo().unwrap();
    document
        .apply(group(
            &document,
            vec![Command::Remove {
                id: object.id.clone(),
            }],
        ))
        .unwrap();
    let removed = document.history.last().unwrap().id.clone();
    document.revert_entry(&removed).unwrap();
    assert_eq!(document.scene.object(&object.id).unwrap(), &object);
    let before = snapshot(&document);
    assert!(document.revert_entry("missing").is_err());
    assert!(document
        .revert_entry(&document.history.last().unwrap().id.clone())
        .is_err());
    assert_eq!(snapshot(&document), before);
}
#[test]
fn transport_rejects_wrong_secret_and_remote_destinations() {
    let bridge = Bridge::start().unwrap();
    let mut connection = bridge.connection.clone();
    connection.token = "wrong".into();
    assert_eq!(
        live::call(&connection, Operation::Inspect).unwrap()["code"],
        "unauthorized"
    );
    connection.address = "8.8.8.8:53".parse().unwrap();
    assert!(live::call(&connection, Operation::Inspect).is_err());
}
#[test]
fn transport_and_mcp_execute_only_on_the_authoritative_thread() {
    let bridge = Bridge::start().unwrap();
    let connection = bridge.connection.clone();
    let mut document = Document::default();
    let mut session = Session::default();
    session.begin("ai:external");
    let op = edit(&session, &document, vec![add()]);
    let client = thread::spawn(move || live::call(&connection, op).unwrap());
    let deadline = Instant::now() + Duration::from_secs(2);
    while document.revision == 0 && Instant::now() < deadline {
        bridge.drain(&mut session, &mut document, false);
        thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(client.join().unwrap()["ok"], true);
    assert_eq!(document.scene.objects.len(), 1);
    let connection = bridge.connection.clone();
    let client = thread::spawn(move || {
        agent::rpc(&connection,json!({"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"inspect","arguments":{}}})).unwrap()
    });
    while !client.is_finished() {
        bridge.drain(&mut session, &mut document, false);
        thread::sleep(Duration::from_millis(5));
    }
    let rpc = client.join().unwrap();
    let scene: Value =
        serde_json::from_str(rpc["result"]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(scene["revision"], 1);
    assert_eq!(
        scene["scene"]["objects"][0]["id"],
        document.scene.objects[0].id
    );
}
#[test]
fn queued_requests_are_revoked_by_stop_and_expire_before_mutation() {
    let bridge = Bridge::start().unwrap();
    let mut document = Document::default();
    let mut session = Session::default();
    session.begin("ai:external");
    let op = edit(&session, &document, vec![add()]);
    let connection = bridge.connection.clone();
    let client = thread::spawn(move || live::call(&connection, op).unwrap());
    thread::sleep(Duration::from_millis(80));
    session.stop();
    let deadline = Instant::now() + Duration::from_secs(2);
    while !client.is_finished() && Instant::now() < deadline {
        bridge.drain(&mut session, &mut document, false);
        thread::sleep(Duration::from_millis(5));
    }
    assert_eq!(client.join().unwrap()["code"], "stopped");
    assert_eq!(document.revision, 0);
    session.begin("ai:external");
    let op = edit(&session, &document, vec![add()]);
    let connection = bridge.connection.clone();
    let client = thread::spawn(move || live::call(&connection, op).unwrap());
    thread::sleep(Duration::from_millis(3300));
    bridge.drain(&mut session, &mut document, false);
    assert_eq!(client.join().unwrap()["code"], "timeout");
    assert_eq!(document.revision, 0);
}
#[test]
fn malformed_and_oversized_requests_never_enter_the_scene() {
    let bridge = Bridge::start().unwrap();
    for text in [
        "{}\n".to_string(),
        "x".repeat(live::MAX_MESSAGE as usize + 1) + "\n",
    ] {
        let mut stream = TcpStream::connect(bridge.connection.address).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        stream.write_all(text.as_bytes()).unwrap();
        let mut line = String::new();
        BufReader::new(stream).read_line(&mut line).unwrap();
        let value: Value = serde_json::from_str(&line).unwrap();
        assert_eq!(value["code"], "invalid_request");
    }
}
#[test]
fn mcp_supports_handshake_tools_notifications_and_protocol_errors() {
    let bridge = Bridge::start().unwrap();
    let connection = &bridge.connection;
    assert!(agent::rpc(
        connection,
        json!({"jsonrpc":"2.0","method":"notifications/initialized"})
    )
    .is_none());
    let init = agent::rpc(
        connection,
        json!({"jsonrpc":"2.0","id":1,"method":"initialize"}),
    )
    .unwrap();
    assert_eq!(init["result"]["serverInfo"]["name"], "editor3d");
    let tools = agent::rpc(
        connection,
        json!({"jsonrpc":"2.0","id":2,"method":"tools/list"}),
    )
    .unwrap();
    assert_eq!(tools["result"]["tools"].as_array().unwrap().len(), 2);
    let error = agent::rpc(
        connection,
        json!({"jsonrpc":"2.0","id":3,"method":"execute_shell"}),
    )
    .unwrap();
    assert_eq!(error["error"]["code"], -32601);
    let error=agent::rpc(connection,json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"apply","arguments":{"scene_id":"x"}}})).unwrap();
    assert_eq!(error["result"]["isError"], true);
}
#[test]
fn descriptor_is_private_and_removed_when_runtime_drops() {
    let bridge = Bridge::start().unwrap();
    let runtime = agent::Runtime::new(&bridge.connection).unwrap();
    let directory = runtime.directory.clone();
    assert_eq!(
        agent::read_connection(&runtime.connection_file)
            .unwrap()
            .token,
        bridge.connection.token
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            std::fs::metadata(&runtime.directory)
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o700
        );
        assert_eq!(
            std::fs::metadata(&runtime.connection_file)
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o600
        );
    }
    drop(runtime);
    assert!(!directory.exists());
}
#[test]
fn event_buffer_is_bounded() {
    let mut session = Session::default();
    for _ in 0..250 {
        session.event(&"a".repeat(5000));
    }
    assert_eq!(session.events.len(), 200);
    assert_eq!(session.events[0].len(), 2000);
}

#[test]
fn real_mcp_binary_keeps_stdout_json_rpc_only() {
    use std::process::{Command as Process, Stdio};
    let bridge = Bridge::start().unwrap();
    let runtime = agent::Runtime::new(&bridge.connection).unwrap();
    let mut child = Process::new(env!("CARGO_BIN_EXE_3d-editor"))
        .args(["mcp", "--connect"])
        .arg(&runtime.connection_file)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(b"{invalid}\n{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\"}\n{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}\n{\"jsonrpc\":\"2.0\",\"id\":2,\"method\":\"tools/list\"}\n").unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
    let lines: Vec<Value> = String::from_utf8(output.stdout)
        .unwrap()
        .lines()
        .map(|line| serde_json::from_str(line).unwrap())
        .collect();
    assert_eq!(lines.len(), 3);
    assert_eq!(lines[0]["error"]["code"], -32700);
    assert_eq!(lines[1]["id"], 1);
    assert_eq!(lines[2]["result"]["tools"].as_array().unwrap().len(), 2);
}
