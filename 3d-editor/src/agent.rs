//! Optional local Codex task runner and stdio MCP adapter for the same binary.
use crate::{
    live::{self, Connection, Operation},
    Result,
};
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{self, Receiver, SyncSender},
        Arc,
    },
    thread,
};

pub struct Runtime {
    pub directory: PathBuf,
    pub connection_file: PathBuf,
}
impl Runtime {
    pub fn new(connection: &Connection) -> Result<Self> {
        let directory = std::env::temp_dir().join(format!("editor3d-{}", crate::scene::new_id()));
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            fs::DirBuilder::new()
                .mode(0o700)
                .create(&directory)
                .map_err(|e| e.to_string())?;
        }
        #[cfg(not(unix))]
        fs::create_dir(&directory).map_err(|e| e.to_string())?;
        let runtime = Self {
            connection_file: directory.join("connection.json"),
            directory,
        };
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options
            .open(&runtime.connection_file)
            .map_err(|e| e.to_string())?;
        serde_json::to_writer(&mut file, connection).map_err(|e| e.to_string())?;
        Ok(runtime)
    }
}
impl Drop for Runtime {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.directory);
    }
}
pub fn read_connection(path: &Path) -> Result<Connection> {
    let bytes = crate::persistence::read_bounded(path, 4096)?;
    serde_json::from_slice(&bytes).map_err(|e| e.to_string())
}
/// One newline-delimited JSON-RPC message per line, stdout reserved for MCP.
pub fn mcp(path: &Path) -> Result<()> {
    let connection = read_connection(path)?;
    let stdin = std::io::stdin();
    let mut input = stdin.lock();
    let mut output = std::io::stdout().lock();
    loop {
        let mut bytes = Vec::new();
        let length = (&mut input)
            .take(live::MAX_MESSAGE + 1)
            .read_until(b'\n', &mut bytes)
            .map_err(|e| e.to_string())?;
        if length == 0 {
            break;
        }
        if length as u64 > live::MAX_MESSAGE || bytes.last() != Some(&b'\n') {
            return Err("MCP-Anfrage zu gross oder unvollständig.".into());
        }
        let response = match serde_json::from_slice::<Value>(&bytes) {
            Ok(request) => rpc(&connection, request),
            Err(_) => Some(
                json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}),
            ),
        };
        if let Some(response) = response {
            serde_json::to_writer(&mut output, &response).map_err(|e| e.to_string())?;
            output.write_all(b"\n").map_err(|e| e.to_string())?;
            output.flush().map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
fn command_schema() -> Value {
    fn object(properties: Value) -> Value {
        let required: Vec<_> = properties.as_object().unwrap().keys().cloned().collect();
        json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
    }
    let vector = json!({"type":"array","items":{"type":"number"},"minItems":3,"maxItems":3});
    let id = json!({"type":"string"});
    let ids = json!({"type":"array","items":id,"minItems":1,"maxItems":256});
    let index = json!({"type":"integer","minimum":0});
    let number = json!({"type":"number"});
    let mut variants = Vec::new();
    for (name, mut properties) in [
        (
            "add",
            json!({"primitive":{"type":"string","enum":["cube","sphere","cylinder","plane"]}}),
        ),
        ("rename", json!({"id":id,"name":{"type":"string"}})),
        ("color", json!({"id":id,"color":vector})),
        ("visibility", json!({"id":id,"visible":{"type":"boolean"}})),
        (
            "transform",
            json!({"id":id,"transform":object(json!({"translation":vector,"rotation_degrees":vector,"scale":vector}))}),
        ),
        (
            "translate_objects",
            json!({"ids":ids,"offset":vector,"snap":{"type":["number","null"]}}),
        ),
        ("duplicate_objects", json!({"ids":ids})),
        ("remove_objects", json!({"ids":ids})),
        ("duplicate", json!({"id":id})),
        ("remove", json!({"id":id})),
        ("extrude", json!({"id":id,"face":index,"distance":number})),
        ("inset", json!({"id":id,"face":index,"factor":number})),
        ("subdivide", json!({"id":id})),
        (
            "move_vertex",
            json!({"id":id,"vertex":index,"position":vector}),
        ),
        (
            "move_edge",
            json!({"id":id,"edge":{"type":"array","items":index,"minItems":2,"maxItems":2},"offset":vector}),
        ),
    ] {
        properties["action"] = json!({"type":"string","enum":[name]});
        variants.push(object(properties));
    }
    json!({"oneOf":variants})
}
pub fn rpc(connection: &Connection, request: Value) -> Option<Value> {
    let id = request.get("id")?.clone();
    let method = request["method"].as_str().unwrap_or("");
    let result = match method {
        "initialize" => {
            json!({"protocolVersion":"2024-11-05","capabilities":{"tools":{}},"serverInfo":{"name":"editor3d","version":env!("CARGO_PKG_VERSION")},"instructions":"Inspect before each edit. Apply one small visible group at a time. Stop on stopped/scene_changed. On paused or conflict re-inspect; never overwrite user edits."})
        }
        "ping" => json!({}),
        "tools/list" => {
            let mut listing = json!({"tools":[
                {"name":"inspect","description":"Read the scene currently visible in the native editor, revision, session and pause state. No file access.","inputSchema":{"type":"object","properties":{},"additionalProperties":false},"annotations":{"readOnlyHint":true}},
                {"name":"apply","description":"Apply a small atomic edit to the visible scene using scene_id, session_id and expected_revision from inspect. Each command appears in the user's history. Errors leave the scene unchanged. Commands: add{primitive:cube|sphere|cylinder|plane}; rename{id,name}; color{id,color:[r,g,b]}; visibility{id,visible}; transform{id,transform:{translation:[x,y,z],rotation_degrees:[x,y,z],scale:[x,y,z]}}; translate_objects{ids,offset:[x,y,z],snap:null}; duplicate{id}; remove{id}; extrude{id,face,distance}; inset{id,face,factor}; subdivide{id}; move_vertex{id,vertex,position:[x,y,z]}; move_edge{id,edge:[i,j],offset:[x,y,z]}. Metres, degrees, positive scales.","inputSchema":{"type":"object","required":["scene_id","session_id","group"],"properties":{"scene_id":{"type":"string"},"session_id":{"type":"string"},"group":{"type":"object","required":["expected_revision","actor","task_path","label","commands"],"properties":{"expected_revision":{"type":"integer","minimum":0},"actor":{"type":"string"},"task_path":{"type":"array","items":{"type":"string"},"maxItems":8},"label":{"type":"string","maxLength":256},"commands":{"type":"array","minItems":1,"maxItems":64,"items":{"type":"object"}}},"additionalProperties":false}},"additionalProperties":false},"annotations":{"readOnlyHint":false,"destructiveHint":true,"idempotentHint":false}}
            ]});
            listing["tools"][1]["inputSchema"]["properties"]["group"]["properties"]["commands"]
                ["items"] = command_schema();
            listing
        }
        "tools/call" => {
            let params = &request["params"];
            let operation = match params["name"].as_str() {
                Some("inspect") => Ok(Operation::Inspect),
                Some("apply") => {
                    let mut args = params["arguments"].clone();
                    if let Some(object) = args.as_object_mut() {
                        object.insert("method".into(), json!("apply"));
                    }
                    serde_json::from_value::<Operation>(args).map_err(|e| e.to_string())
                }
                _ => Err("Unbekanntes Werkzeug.".into()),
            };
            let value = match operation {
                Ok(op) => live::call(connection, op)
                    .unwrap_or_else(|e| live::failure("connection_error", &e)),
                Err(error) => {
                    let message = format!("MCP abgewiesen: {error} · {}", params["arguments"]);
                    let _ = live::call(
                        connection,
                        Operation::Log {
                            message: message.chars().take(2000).collect(),
                        },
                    );
                    live::failure("invalid_command", &error)
                }
            };
            json!({"content":[{"type":"text","text":value.to_string()}],"isError":value["ok"]!=true})
        }
        _ => {
            return Some(
                json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":"Method not found"}}),
            )
        }
    };
    Some(json!({"jsonrpc":"2.0","id":id,"result":result}))
}

pub struct Agent {
    child: Child,
    messages: Receiver<String>,
    paused: Arc<AtomicBool>,
    reaped: bool,
}
fn send_event(send: &SyncSender<String>, text: String) {
    let _ = send.try_send(text.chars().take(2000).collect());
}
fn executable() -> Result<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from);
    let mut directories: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|p| std::env::split_paths(&p).collect())
        .unwrap_or_default();
    if let Some(home) = home {
        directories.extend([
            home.join(".npm-global/bin"),
            home.join(".local/bin"),
            home.join("bin"),
        ]);
    }
    directories.extend([
        PathBuf::from("/opt/homebrew/bin"),
        PathBuf::from("/usr/local/bin"),
    ]);
    directories
        .into_iter()
        .map(|p| p.join(if cfg!(windows) { "codex.exe" } else { "codex" }))
        .find(|p| p.is_file())
        .ok_or_else(|| {
            "Codex CLI nicht gefunden. Codex installieren und mit codex login anmelden.".into()
        })
}
impl Agent {
    pub fn start(runtime: &Runtime, prompt: &str) -> Result<Self> {
        Self::start_provider(runtime, prompt, None)
    }
    pub fn start_local(runtime: &Runtime, prompt: &str, model: &str) -> Result<Self> {
        if model.is_empty()
            || model.len() > 160
            || !model
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"/_.:-".contains(&c))
        {
            return Err("Ungültiger lokaler Modellname.".into());
        }
        Self::start_provider(runtime, prompt, Some(model))
    }
    fn start_provider(runtime: &Runtime, prompt: &str, local_model: Option<&str>) -> Result<Self> {
        if prompt.trim().is_empty() || prompt.len() > 16000 {
            return Err("Auftrag benötigt 1–16000 Zeichen.".into());
        }
        let binary = std::env::current_exe().map_err(|e| e.to_string())?;
        let mut command;
        if let Some(model) = local_model {
            let backend = binary
                .parent()
                .and_then(|p| p.parent())
                .ok_or("Editor-Pfad fehlt")?
                .join(if cfg!(windows) {
                    "k-creative-server.exe"
                } else {
                    "k-creative-server"
                });
            if backend.is_file() {
                command = Command::new(backend);
            } else {
                let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .parent()
                    .ok_or("Quellpfad fehlt")?
                    .to_path_buf();
                let python = repo.join(if cfg!(windows) {
                    ".venv/Scripts/python.exe"
                } else {
                    ".venv/bin/python"
                });
                if !python.is_file() {
                    return Err("Lokaler Modelladapter fehlt. Vollständige K-Creative-Installation verwenden.".into());
                }
                command = Command::new(python);
                command.arg(repo.join("studio/server.py"));
            }
            command
                .arg("--local-scene-agent")
                .arg(&runtime.connection_file)
                .arg(model)
                .arg(&binary);
        } else {
            command = Command::new(executable()?);
            command
                .args([
                    "exec",
                    "--ignore-user-config",
                    "--ignore-rules",
                    "--ephemeral",
                    "--skip-git-repo-check",
                    "--sandbox",
                    "read-only",
                    "--json",
                    "--color",
                    "never",
                ])
                .arg("-c")
                .arg("approval_policy=\"never\"")
                .arg("-c")
                .arg(format!("mcp_servers.editor3d.command={}", json!(binary)))
                .arg("-c")
                .arg(format!(
                    "mcp_servers.editor3d.args={}",
                    json!([
                        "mcp",
                        "--connect",
                        runtime.connection_file.to_string_lossy()
                    ])
                ))
                .arg("-c")
                .arg("mcp_servers.editor3d.enabled_tools=[\"inspect\",\"apply\"]")
                .arg("-c")
                .arg("mcp_servers.editor3d.tools.inspect.approval_mode=\"approve\"")
                .arg("-c")
                .arg("mcp_servers.editor3d.tools.apply.approval_mode=\"approve\"")
                .arg("-c")
                .arg("features.shell_tool=false")
                .arg("-c")
                .arg("features.unified_exec=false")
                .arg("-");
        }
        command
            .current_dir(&runtime.directory)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        if local_model.is_none() {
            command
                .env_remove("K_CREATIVE_AI_BROKER_URL")
                .env_remove("K_CREATIVE_AI_BROKER_TOKEN");
        }
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        let mut child = command
            .spawn()
            .map_err(|e| format!("Codex konnte nicht starten: {e}"))?;
        let text = if local_model.is_some() {
            prompt.to_owned()
        } else {
            format!("You edit the scene in the running native 3d-editor through editor3d MCP only. Never use shell, files, other tools or external actions. Every command must include an action field such as action=add and primitive=sphere. Inspect before each small atomic edit. On schema errors correct the command and retry; on other errors respect the stated barrier. Use the inspected scene_id/session_id/revision. Keep each visible step meaningful and undoable. The human may edit at any time. On conflict re-inspect and respect their changes. On paused/busy wait briefly by inspecting again, without flooding calls. On stopped/scene_changed stop immediately. On errors explain honestly; never claim unapplied changes. Provide short progress and final notes in German, no private reasoning. User task:\n{prompt}")
        };
        if let Some(mut stdin) = child.stdin.take() {
            if let Err(e) = stdin.write_all(text.as_bytes()) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(e.to_string());
            }
        }
        let (send, messages) = mpsc::sync_channel(64);
        let stdout = child.stdout.take().ok_or("Codex-Ausgabe fehlt.")?;
        let stderr = child.stderr.take().ok_or("Codex-Fehlerausgabe fehlt.")?;
        let output = send.clone();
        thread::spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                if (&mut reader)
                    .take(256 * 1024)
                    .read_line(&mut line)
                    .unwrap_or(0)
                    == 0
                {
                    break;
                }
                if let Ok(event) = serde_json::from_str::<Value>(&line) {
                    if event["type"] == "item.completed" && event["item"]["type"] == "agent_message"
                    {
                        if let Some(text) = event["item"]["text"].as_str() {
                            send_event(&output, format!("KI: {text}"));
                        }
                    } else if event["type"] == "error" || event["type"] == "turn.failed" {
                        send_event(
                            &output,
                            format!(
                                "Codex: {}",
                                event["message"]
                                    .as_str()
                                    .or(event["error"]["message"].as_str())
                                    .unwrap_or("Auftrag fehlgeschlagen")
                            ),
                        );
                    }
                }
            }
        });
        thread::spawn(move || {
            let mut reader = BufReader::new(stderr);
            loop {
                let mut line = String::new();
                if (&mut reader).take(8192).read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                } // Only actionable CLI startup errors; never token/config/debug dumps.
                if line.contains("unexpected argument")
                    || line.contains("not logged in")
                    || line.contains("Please log in")
                {
                    send_event(&send, format!("Codex: {}", line.trim()));
                }
            }
        });
        Ok(Self {
            child,
            messages,
            paused: Arc::new(AtomicBool::new(false)),
            reaped: false,
        })
    }
    pub fn drain(&self) -> Vec<String> {
        self.messages.try_iter().take(64).collect()
    }
    pub fn finished(&mut self) -> Option<String> {
        match self.child.try_wait() {
            Ok(Some(status)) => {
                self.reaped = true;
                Some(if status.success() {
                    "KI-Auftrag beendet".into()
                } else {
                    format!("KI-Prozess beendet ({status}). Gewählten Anbieter und Modell prüfen.")
                })
            }
            Ok(None) => None,
            Err(e) => Some(format!("Codex-Prozessfehler: {e}")),
        }
    }
    pub fn pause(&self, pause: bool) {
        if self.paused.swap(pause, Ordering::Relaxed) == pause {
            return;
        }
        #[cfg(unix)]
        {
            let signal = if pause { "-STOP" } else { "-CONT" };
            let _ = Command::new("/bin/kill")
                .args([signal, &format!("-{}", self.child.id())])
                .status();
        }
    }
    pub fn stop(&mut self) {
        if self.reaped {
            return;
        }
        self.pause(false);
        #[cfg(unix)]
        {
            let _ = Command::new("/bin/kill")
                .args(["-TERM", &format!("-{}", self.child.id())])
                .status();
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
        self.reaped = true;
    }
}
impl Drop for Agent {
    fn drop(&mut self) {
        self.stop();
    }
}
