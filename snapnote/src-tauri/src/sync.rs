//! Device-to-device sync on the local network. The Rust side only moves
//! opaque payloads: the workspace encrypts every message with the shared
//! passphrase (AES-256-GCM) and merges the result, so nothing readable ever
//! crosses the network and no server or account is involved.

use std::{
    collections::HashMap,
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs, UdpSocket},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Mutex,
    },
    time::Duration,
};

use tauri::{Emitter, Manager};

pub const PORT: u16 = 47321;
const MAGIC: &[u8; 8] = b"SNAPSYN1";
const MAX_FRAME: u64 = 300_000_000;

#[derive(Default)]
pub struct SyncState {
    listening: AtomicBool,
    next_id: AtomicU64,
    /// Requests waiting for the workspace: their payload and reply channel.
    pending: Mutex<HashMap<u64, (Option<String>, mpsc::Sender<String>)>>,
}

fn write_frame(stream: &mut TcpStream, data: &[u8]) -> std::io::Result<()> {
    stream.write_all(MAGIC)?;
    stream.write_all(&(data.len() as u64).to_be_bytes())?;
    stream.write_all(data)?;
    stream.flush()
}

fn read_frame(stream: &mut TcpStream) -> Result<String, String> {
    let mut header = [0u8; 16];
    stream
        .read_exact(&mut header)
        .map_err(|e| format!("The other device did not answer: {e}"))?;
    if &header[..8] != MAGIC {
        return Err("The other device is not running SnapNote sync.".into());
    }
    let length = u64::from_be_bytes(header[8..].try_into().unwrap_or_default());
    if length > MAX_FRAME {
        return Err("The sync message is too large.".into());
    }
    let mut data = vec![0u8; length as usize];
    stream
        .read_exact(&mut data)
        .map_err(|e| format!("Sync was interrupted: {e}"))?;
    String::from_utf8(data).map_err(|_| "The sync message is corrupt.".into())
}

/// This computer's address on the local network, for the other device to use.
pub fn local_address() -> Option<String> {
    // Connecting a UDP socket sends nothing; it only picks the outgoing interface.
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    Some(format!("{}:{PORT}", socket.local_addr().ok()?.ip()))
}

/// Start or stop accepting sync from other devices.
pub fn listen(app: &tauri::AppHandle, enabled: bool) -> Result<Option<String>, String> {
    let state = app.state::<SyncState>();
    if !enabled {
        state.listening.store(false, Ordering::SeqCst);
        return Ok(None);
    }
    if state.listening.swap(true, Ordering::SeqCst) {
        return Ok(local_address());
    }
    let listener = TcpListener::bind(("0.0.0.0", PORT))
        .and_then(|l| l.set_nonblocking(true).map(|_| l))
        .map_err(|e| {
            state.listening.store(false, Ordering::SeqCst);
            format!("Could not accept sync on port {PORT}: {e}")
        })?;
    let handle = app.clone();
    std::thread::spawn(move || {
        let state = handle.state::<SyncState>();
        while state.listening.load(Ordering::SeqCst) {
            match listener.accept() {
                // One exchange at a time keeps merges simple and slows guessing.
                Ok((stream, _)) => serve(&handle, stream),
                Err(_) => std::thread::sleep(Duration::from_millis(200)),
            }
        }
    });
    Ok(local_address())
}

fn serve(app: &tauri::AppHandle, mut stream: TcpStream) {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(60)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(60)));
    let reply = match read_frame(&mut stream) {
        Ok(payload) => {
            let state = app.state::<SyncState>();
            let id = state.next_id.fetch_add(1, Ordering::SeqCst);
            let (sender, receiver) = mpsc::channel();
            if let Ok(mut pending) = state.pending.lock() {
                pending.insert(id, (Some(payload), sender));
            }
            let _ = app.emit("sync-request", id);
            let reply = receiver
                .recv_timeout(Duration::from_secs(120))
                .unwrap_or_else(|_| r#"{"error":"SnapNote did not respond."}"#.into());
            if let Ok(mut pending) = state.pending.lock() {
                pending.remove(&id);
            }
            reply
        }
        Err(error) => serde_json::json!({ "error": error }).to_string(),
    };
    if reply.starts_with(r#"{"error""#) {
        // Make passphrase guessing slow.
        std::thread::sleep(Duration::from_secs(2));
    }
    let _ = write_frame(&mut stream, reply.as_bytes());
}

/// The workspace collects an incoming request's payload once.
pub fn take(app: &tauri::AppHandle, id: u64) -> Result<String, String> {
    app.state::<SyncState>()
        .pending
        .lock()
        .map_err(|_| "Sync state unavailable")?
        .get_mut(&id)
        .and_then(|(payload, _)| payload.take())
        .ok_or_else(|| "This sync request has expired.".into())
}

pub fn reply(app: &tauri::AppHandle, id: u64, payload: String) {
    if let Ok(pending) = app.state::<SyncState>().pending.lock() {
        if let Some((_, sender)) = pending.get(&id) {
            let _ = sender.send(payload);
        }
    }
}

fn resolve(address: &str) -> Result<SocketAddr, String> {
    let address = address.trim();
    let with_port = if address.parse::<SocketAddr>().is_ok() || address.contains(':') {
        address.to_string()
    } else {
        format!("{address}:{PORT}")
    };
    with_port
        .to_socket_addrs()
        .map_err(|_| format!("Could not find a device at “{address}”."))?
        .next()
        .ok_or_else(|| format!("Could not find a device at “{address}”."))
}

/// Send this device's encrypted workspace and return the other device's answer.
pub fn exchange(address: &str, payload: &str) -> Result<String, String> {
    let target = resolve(address)?;
    let mut stream = TcpStream::connect_timeout(&target, Duration::from_secs(5)).map_err(|_| {
        format!("Could not reach {target}. Check that sync is on there and both devices share a network.")
    })?;
    stream
        .set_read_timeout(Some(Duration::from_secs(180)))
        .and_then(|_| stream.set_write_timeout(Some(Duration::from_secs(60))))
        .map_err(|e| e.to_string())?;
    write_frame(&mut stream, payload.as_bytes()).map_err(|e| format!("Sync failed: {e}"))?;
    read_frame(&mut stream)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames_round_trip_and_reject_foreign_traffic() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let request = read_frame(&mut stream).unwrap();
            write_frame(&mut stream, format!("echo {request}").as_bytes()).unwrap();
            let (mut stream, _) = listener.accept().unwrap();
            read_frame(&mut stream)
        });
        assert_eq!(exchange(&address, "hello").unwrap(), "echo hello");
        let mut stranger = TcpStream::connect(&address).unwrap();
        stranger.write_all(b"GET / HTTP/1.1\r\n\r\n").unwrap();
        assert!(server.join().unwrap().is_err());
        assert_eq!(resolve("127.0.0.1").unwrap().port(), PORT);
    }
}
