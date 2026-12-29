"""Lab only: interrupt a native SFTP file-data response after its first bytes."""

import pathlib
import signal
import subprocess
import sys
import time

server = subprocess.Popen(["/usr/lib/openssh/sftp-server"], stdout=subprocess.PIPE)
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
try:
    while True:
        header = server.stdout.read(4)
        if len(header) != 4:
            break
        packet = server.stdout.read(int.from_bytes(header, "big"))
        output = sys.stdout.buffer
        if packet and packet[0] == 103:  # SSH_FXP_DATA
            midpoint = len(packet) // 2
            output.write(header + packet[:midpoint])
            output.flush()
            pathlib.Path("/tmp/ssh-transfer-started").touch()
            time.sleep(20)
            output.write(packet[midpoint:])
        else:
            output.write(header + packet)
        output.flush()
finally:
    server.terminate()
    server.wait()
