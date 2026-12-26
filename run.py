"""Start Verdia:  python run.py          (this computer only)
                  python run.py --lan    (also phones on the same Wi-Fi)"""
import os
import socket
import sys
import threading
import webbrowser


def free_port(host, start=8000):
    for port in range(start, start + 50):
        with socket.socket() as s:
            try:
                s.bind((host, port))
                return port
            except OSError:
                continue
    sys.exit("No free port between 8000 and 8049.")


def lan_address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try:
            s.connect(("192.0.2.1", 9))  # sends nothing; only asks which network would be used
            return s.getsockname()[0]
        except OSError:
            return None


if __name__ == "__main__":
    lan = "--lan" in sys.argv
    host = "0.0.0.0" if lan else "127.0.0.1"  # nosec B104
    port, address = free_port(host), lan_address() if lan else None
    if address:
        os.environ["VERDIA_HOSTS"] = f"localhost,127.0.0.1,{address}"
    import uvicorn

    print(f"\n  Verdia is running at http://localhost:{port}" + (f"\n  On a phone:          http://{address}:{port}" if address else "") + "\n  Press Ctrl+C to stop.\n", flush=True)
    if "--no-browser" not in sys.argv:
        threading.Timer(1.2, webbrowser.open, [f"http://localhost:{port}"]).start()
    uvicorn.run("backend.app:app", host=host, port=port, log_level="warning", server_header=False)
