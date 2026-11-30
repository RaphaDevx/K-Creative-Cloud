//! Local, session-scoped command bridge. Only the GUI thread mutates its Document.
use crate::{
    commands::{CommandGroup, Document},
    scene::new_id,
    Result,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{self, Receiver, SyncSender},
        Arc,
    },
    thread,
    time::{Duration, Instant},
};

pub const MAX_MESSAGE: u64 = 2 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(5);
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Connection {
    pub address: SocketAddr,
    pub token: String,
}
#[derive(Debug, Serialize, Deserialize)]
#[serde(tag = "method", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Inspect,
    Log {
        message: String,
    },
    Apply {
        scene_id: String,
        session_id: String,
        group: CommandGroup,
    },
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    token: String,
    operation: Operation,
}
struct Envelope {
    operation: Operation,
    deadline: Instant,
    reply: SyncSender<Value>,
}
pub struct Bridge {
    pub connection: Connection,
    incoming: Receiver<Envelope>,
    stop: Arc<AtomicBool>,
}
impl Drop for Bridge {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
    }
}
impl Bridge {
    pub fn start() -> Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        listener.set_nonblocking(true).map_err(|e| e.to_string())?;
        let connection = Connection {
            address: listener.local_addr().map_err(|e| e.to_string())?,
            token: format!("{}{}", new_id(), new_id()),
        };
        let (send, incoming) = mpsc::sync_channel(8);
        let stop = Arc::new(AtomicBool::new(false));
        let done = stop.clone();
        let token = connection.token.clone();
        let clients = Arc::new(AtomicUsize::new(0));
        thread::spawn(move || {
            while !done.load(Ordering::Relaxed) {
                match listener.accept() {
                    Ok((stream, _)) => {
                        if clients.load(Ordering::Relaxed) >= 4 {
                            continue;
                        }
                        clients.fetch_add(1, Ordering::Relaxed);
                        let clients = clients.clone();
                        let send = send.clone();
                        let token = token.clone();
                        thread::spawn(move || {
                            let _ = serve(stream, &token, &send);
                            clients.fetch_sub(1, Ordering::Relaxed);
                        });
                    }
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(10))
                    }
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            connection,
            incoming,
            stop,
        })
    }
    /// Called on the GUI thread after user input. Expired requests cannot mutate.
    pub fn drain(&self, session: &mut Session, document: &mut Document, busy: bool) -> usize {
        let mut changed = 0;
        for _ in 0..4 {
            let Ok(envelope) = self.incoming.try_recv() else {
                break;
            };
            let before = document.revision;
            let result = if Instant::now() >= envelope.deadline {
                failure("timeout", "Anfrage abgelaufen.")
            } else {
                session.handle(document, envelope.operation, busy)
            };
            if document.revision != before {
                changed += 1;
            }
            let _ = envelope.reply.send(result);
        }
        changed
    }
}
fn serve(mut stream: TcpStream, token: &str, send: &SyncSender<Envelope>) -> Result<()> {
    // Accepted sockets inherit O_NONBLOCK on BSD/macOS. The per-connection
    // worker must wait for a complete frame, with the bounded timeouts below.
    stream.set_nonblocking(false).map_err(|e| e.to_string())?;
    stream
        .set_read_timeout(Some(TIMEOUT))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(TIMEOUT))
        .map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new((&stream).take(MAX_MESSAGE + 1))
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    let oversized = line.len() as u64 > MAX_MESSAGE;
    let response = if oversized || !line.ends_with('\n') {
        failure("invalid_request", "Anfrage zu gross oder unvollständig.")
    } else {
        match serde_json::from_str::<Request>(&line) {
            Ok(request) if request.token == token => {
                let (reply, receive) = mpsc::sync_channel(1);
                match send.try_send(Envelope {
                    operation: request.operation,
                    deadline: Instant::now() + Duration::from_secs(3),
                    reply,
                }) {
                    Ok(()) => receive
                        .recv_timeout(TIMEOUT)
                        .unwrap_or_else(|_| failure("timeout", "Editor antwortet nicht.")),
                    Err(_) => failure("busy", "Editor-Warteschlange voll."),
                }
            }
            Ok(_) => failure("unauthorized", "Ungültiger Sitzungsschlüssel."),
            Err(_) => failure("invalid_request", "Ungültige Anfrage."),
        }
    };
    serde_json::to_writer(&mut stream, &response).map_err(|e| e.to_string())?;
    stream.write_all(b"\n").map_err(|e| e.to_string())?;
    if oversized {
        // Closing a BSD socket with unread request bytes can discard the error
        // response with ECONNRESET. Finish our response first, then discard only
        // a bounded remainder; hostile clients cannot hold this worker open.
        let _ = stream.shutdown(std::net::Shutdown::Write);
        let _ = stream.set_read_timeout(Some(Duration::from_millis(50)));
        let _ = std::io::copy(&mut stream.take(64 * 1024), &mut std::io::sink());
    }
    Ok(())
}
pub fn call(connection: &Connection, operation: Operation) -> Result<Value> {
    if !connection.address.ip().is_loopback() {
        return Err("Nur lokale Editor-Verbindungen sind erlaubt.".into());
    }
    let mut stream =
        TcpStream::connect_timeout(&connection.address, TIMEOUT).map_err(|e| e.to_string())?;
    stream
        .set_read_timeout(Some(TIMEOUT + Duration::from_secs(1)))
        .map_err(|e| e.to_string())?;
    stream
        .set_write_timeout(Some(TIMEOUT))
        .map_err(|e| e.to_string())?;
    let mut frame = serde_json::to_vec(&Request {
        token: connection.token.clone(),
        operation,
    })
    .map_err(|e| e.to_string())?;
    frame.push(b'\n');
    if frame.len() as u64 > MAX_MESSAGE {
        return Err("Editor-Anfrage zu gross.".into());
    }
    stream.write_all(&frame).map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(stream.take(64 * MAX_MESSAGE + 1))
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    if line.len() as u64 > 64 * MAX_MESSAGE {
        return Err("Editor-Antwort zu gross.".into());
    }
    serde_json::from_str(&line).map_err(|e| e.to_string())
}
pub fn failure(code: &str, message: &str) -> Value {
    json!({"ok":false,"code":code,"error":message})
}
#[derive(Default)]
pub struct Session {
    pub id: Option<String>,
    pub paused: bool,
    pub actor: String,
    pub events: Vec<String>,
}
impl Session {
    pub fn begin(&mut self, actor: &str) {
        self.id = Some(new_id());
        self.actor = actor.into();
        self.paused = false;
        self.event("KI-Sitzung gestartet");
    }
    pub fn pause(&mut self) {
        if self.id.is_some() && !self.paused {
            self.paused = true;
            self.event("KI pausiert: eigene Bearbeitung möglich");
        }
    }
    pub fn resume(&mut self) {
        if self.id.is_some() {
            self.paused = false;
            self.event("KI fortgesetzt; Szene vor nächstem Befehl neu lesen");
        }
    }
    pub fn stop(&mut self) {
        self.id = None;
        self.paused = true;
        self.event("KI gestoppt; ausstehende Befehle verworfen");
    }
    pub fn event(&mut self, text: &str) {
        self.events.push(text.chars().take(2000).collect());
        if self.events.len() > 200 {
            self.events.remove(0);
        }
    }
    pub fn handle(&mut self, document: &mut Document, operation: Operation, busy: bool) -> Value {
        match operation {
            Operation::Log { message } => {
                self.event(&message);
                json!({"ok":true})
            }
            Operation::Inspect => {
                json!({"ok":true,"scene_id":document.scene.id,"session_id":self.id,"paused":self.paused,"busy":busy,"revision":document.revision,"scene":document.scene})
            }
            Operation::Apply {
                scene_id,
                session_id,
                mut group,
            } => {
                let rejected = if self.id.as_deref() != Some(session_id.as_str()) {
                    Some(("stopped", "KI-Sitzung beendet oder ersetzt."))
                } else if self.paused {
                    Some((
                        "paused",
                        "KI pausiert. Auf Fortsetzen durch den Nutzer warten.",
                    ))
                } else if busy {
                    Some((
                        "busy",
                        "Nutzer bearbeitet gerade. Szene neu lesen und später versuchen.",
                    ))
                } else if scene_id != document.scene.id {
                    Some((
                        "scene_changed",
                        "Anderes Dokument geöffnet. Auftrag neu starten.",
                    ))
                } else if group.expected_revision != document.revision {
                    Some((
                        "conflict",
                        "Szene wurde geändert. Neu lesen und Auftrag neu planen.",
                    ))
                } else {
                    None
                };
                if let Some((code, message)) = rejected {
                    self.event(&format!("Abgewiesen ({code}): {}", group.label));
                    return failure(code, message);
                }
                group.actor = self.actor.clone();
                let label = group.label.clone();
                match document.apply(group) {
                    Ok(()) => {
                        self.event(&format!("r{} · {}", document.revision, label));
                        json!({"ok":true,"revision":document.revision,"history_id":document.history.last().map(|e|&e.id)})
                    }
                    Err(e) => {
                        self.event(&format!("Fehler: {e}"));
                        failure("invalid_command", &e)
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn inherited_nonblocking_stream_waits_for_a_fragmented_request() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut client = TcpStream::connect(listener.local_addr().unwrap()).unwrap();
        client
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        let (accepted, _) = listener.accept().unwrap();
        // BSD/macOS may inherit the listening socket's nonblocking mode.
        // Force that mode on every platform to reproduce the original failure.
        accepted.set_nonblocking(true).unwrap();
        let (send, incoming) = mpsc::sync_channel(1);
        let server = thread::spawn(move || serve(accepted, "fragment-test", &send));
        let gui = thread::spawn(move || {
            let envelope = incoming.recv_timeout(Duration::from_secs(2)).unwrap();
            assert!(matches!(envelope.operation, Operation::Inspect));
            envelope.reply.send(json!({"ok":true})).unwrap();
        });
        client.write_all(b"{\"token\":\"fragment-test\",").unwrap();
        thread::sleep(Duration::from_millis(50));
        client
            .write_all(b"\"operation\":{\"method\":\"inspect\"}}\n")
            .unwrap();
        let mut response = String::new();
        BufReader::new(client).read_line(&mut response).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&response).unwrap()["ok"],
            true
        );
        server.join().unwrap().unwrap();
        gui.join().unwrap();
    }
}
