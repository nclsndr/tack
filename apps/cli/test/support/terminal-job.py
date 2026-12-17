"""Run a command in a real terminal, then press Ctrl-C in that terminal or close it on request.

The command leads its own session and is the terminal's foreground job; its output is copied to
stdout. The line `interrupt` on stdin presses Ctrl-C: the terminal interrupts every process of its
foreground job and stays open. Any other line closes the terminal the way a closed terminal window
does: the shell hangs up every process of its foreground job at once, then the terminal goes away.
The exit status is the command's, or 128 plus the signal that ended it.
"""

import os
import pty
import select
import signal
import sys

pid, master = pty.fork()
if pid == 0:
    os.execvp(sys.argv[1], sys.argv[1:])

inputs = [master, sys.stdin]
while master in inputs:
    readable, _, _ = select.select(inputs, [], [])
    if sys.stdin in readable:
        inputs.remove(sys.stdin)
        if sys.stdin.readline() == "interrupt\n":
            os.write(master, b"\x03")
        else:
            os.killpg(os.tcgetpgrp(master), signal.SIGHUP)
            os.close(master)
            inputs.remove(master)
    elif master in readable:
        try:
            data = os.read(master, 65536)
        except OSError:
            data = b""
        if data == b"":
            os.close(master)
            inputs.remove(master)
        else:
            sys.stdout.buffer.write(data)
            sys.stdout.flush()

_, status = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(status) if os.WIFEXITED(status) else 128 + os.WTERMSIG(status))
