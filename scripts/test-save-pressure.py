"""Exercise real save limits on disposable CI workers, never the system volume."""

import contextlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time

MIB = 1024 * 1024
WINDOWS = sys.platform == "win32"
MAC = sys.platform == "darwin"
FLAGS = subprocess.CREATE_NO_WINDOW if WINDOWS else 0


def run(*args, timeout=120, cwd=None):
    result = subprocess.run(
        args, stdin=subprocess.DEVNULL, capture_output=True, text=True,
        creationflags=FLAGS, timeout=timeout, errors="replace", cwd=cwd,
    )
    if result.returncode:
        raise RuntimeError(result.stdout[-1600:] + result.stderr[-1600:])
    return result.stdout


@contextlib.contextmanager
def volume(root):
    mount = root / "mnt"
    mount.mkdir()
    if WINDOWS:
        # CI may supply a short (8.3) temporary path. Use one canonical image path.
        root = root.resolve(strict=True)
        image = root / "test.vhd"
        script = root / "create.txt"
        # DiskPart stops on the first error. Select only the new virtual disk.
        letter = next(c for c in "ZYXWVUTSR" if not Path(c + ":/").exists())
        select = f'select vdisk file="{image}"'
        try:
            commands = [
                f'create vdisk file="{image}" maximum=64 type=expandable',
                select, "attach vdisk", "create partition primary",
                "format fs=ntfs quick label=GPPressure", f"assign letter={letter}",
            ]
            script.write_text("\n".join(commands) + "\n", encoding="ascii")
            run("diskpart.exe", "/s", script)
            yield Path(letter + ":/")
        finally:
            if image.exists():
                # A second DiskPart session reported an attached image as
                # detached on hosted Windows. Dismount this exact image by path.
                run(
                    "powershell.exe", "-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
                    "Dismount-DiskImage -ImagePath (Join-Path $PWD.Path 'test.vhd') "
                    "-Confirm:$false -ErrorAction Stop",
                    cwd=root,
                )
                # A successful detach may still leave a transient file lock.
                for attempt in range(6):
                    try:
                        image.unlink()
                        break
                    except PermissionError:
                        if attempt == 5:
                            raise
                        time.sleep(1)
    elif MAC:
        image = root / "test.dmg"
        run("hdiutil", "create", "-size", "64m", "-fs", "HFS+", "-volname", "GPPressure", image)
        run("hdiutil", "attach", "-nobrowse", "-mountpoint", mount, image)
        try:
            yield mount
        finally:
            run("hdiutil", "detach", mount)
    elif os.environ.get("GITHUB_ACTIONS") == "true":
        run("sudo", "-n", "mount", "-t", "tmpfs", "-o", "size=64m,mode=0700,uid=" + str(os.getuid()), "tmpfs", mount)
        try:
            yield mount
        finally:
            run("sudo", "-n", "umount", mount)
    else:
        # Outside CI only the private 64 MiB shm of a disposable container.
        if not Path("/.dockerenv").is_file():
            raise RuntimeError("use the validation container")
        yield Path("/dev/shm")


def windows_memory_limit(pid):
    """Cap only the waiting child. Keep the job handle open until release."""
    import ctypes as c
    from ctypes.wintypes import DWORD, HANDLE, BOOL

    class Basic(c.Structure):
        _fields_ = [
            ("times", c.c_int64 * 2), ("flags", DWORD),
            ("working_set", c.c_size_t * 2), ("active", DWORD),
            ("affinity", c.c_size_t), ("priority", DWORD), ("scheduling", DWORD),
        ]

    class Extended(c.Structure):
        _fields_ = [
            ("basic", Basic), ("io", c.c_uint64 * 6),
            ("process_memory", c.c_size_t), ("other", c.c_size_t * 3),
        ]

    class Counters(c.Structure):
        _fields_ = [
            ("size", DWORD), ("faults", DWORD), ("usage", c.c_size_t * 8),
            ("private_bytes", c.c_size_t),
        ]

    kernel = c.WinDLL("kernel32", use_last_error=True)

    def call(name, result, *types):
        fn = getattr(kernel, name)
        fn.restype, fn.argtypes = result, types

        def checked(*args):
            value = fn(*args)
            if not value:
                raise c.WinError(c.get_last_error())
            return value
        return checked

    close = call("CloseHandle", BOOL, HANDLE)
    job = call("CreateJobObjectW", HANDLE, c.c_void_p, c.c_void_p)(None, None)
    try:
        # SET_QUOTA | TERMINATE | QUERY_INFORMATION | VM_READ
        process = call("OpenProcess", HANDLE, DWORD, BOOL, DWORD)(0x511, False, pid)
        try:
            call("AssignProcessToJobObject", BOOL, HANDLE, HANDLE)(job, process)
            info = Counters(size=c.sizeof(Counters))
            call("K32GetProcessMemoryInfo", BOOL, HANDLE, c.POINTER(Counters), DWORD)(
                process, c.byref(info), info.size)
            if not info.private_bytes:
                raise RuntimeError("private commit unavailable")
            cap = info.private_bytes + 2 * MIB
            limits = Extended(process_memory=cap)
            limits.basic.flags = 0x100  # JOB_OBJECT_LIMIT_PROCESS_MEMORY
            configure = call("SetInformationJobObject", BOOL, HANDLE, c.c_int, c.POINTER(Extended), DWORD)
            configure(job, 9, c.byref(limits), c.sizeof(limits))
            yield cap
            configure(job, 9, c.byref(Extended()), c.sizeof(limits))
        finally:
            close(process)
    finally:
        close(job)


@contextlib.contextmanager
def memory_limit(pid):
    if WINDOWS:
        yield from windows_memory_limit(pid)
    else:
        import resource
        current = int(Path(f"/proc/{pid}/statm").read_text().split()[0]) * os.sysconf("SC_PAGE_SIZE")
        cap = current + 2 * MIB
        previous = resource.prlimit(pid, resource.RLIMIT_AS)
        resource.prlimit(pid, resource.RLIMIT_AS, (cap, previous[1]))
        try:
            yield cap
        finally:
            resource.prlimit(pid, resource.RLIMIT_AS, previous)


def exercise(executable, test, directory=None):
    env = os.environ.copy()
    # Additional glibc arenas reserve virtual space before RLIMIT_AS is set.
    # Reusing that space can entirely bypass the intended allocation test.
    if sys.platform == "linux":
        env["MALLOC_ARENA_MAX"] = "1"
    if directory:
        env["GLITCHPAD_PRESSURE_VOLUME"] = str(directory)
    with subprocess.Popen(
        [executable, "--ignored", "--exact", test, "--nocapture"],
        env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        creationflags=FLAGS, text=True, errors="replace",
    ) as child:
        timer = threading.Timer(90, child.kill)
        timer.start()

        def send(command):
            child.stdin.write(command + "\n")
            child.stdin.flush()

        def expect(message):
            for line in child.stdout:
                print(line, end="", flush=True)
                if line.rstrip().endswith("S067 " + message):
                    return
            raise RuntimeError("missing observation: " + message)

        try:
            if directory:
                expect("storage refused")
                (directory / "filler").unlink()
                send("released")
                expect("storage verified")
            else:
                if not MAC:
                    expect("memory ready")
                    with memory_limit(child.pid) as cap:
                        print("S067 process limit bytes", cap, flush=True)
                        send("limited")
                        expect("decode finished")
                    send("released")
                expect("memory verified")
            print(child.stdout.read())
            if child.wait():
                raise RuntimeError("pressure test failed")
        finally:
            timer.cancel()
            if child.poll() is None:
                child.kill()


def main():
    if (WINDOWS or MAC) and os.environ.get("GITHUB_ACTIONS") != "true":
        raise RuntimeError("native volume provisioning is limited to disposable CI")
    messages = run("cargo", "test", "-p", "glitchpad-host", "--lib", "--locked",
                   "--no-run", "--message-format=json", timeout=900)
    executable, = [obj["executable"] for obj in map(json.loads, messages.splitlines())
                   if obj.get("executable") and obj["profile"]["test"]]
    exercise(executable, "pdf_save::tests::constrained_decode")
    with tempfile.TemporaryDirectory() as temp, volume(Path(temp)) as device:
        capacity = shutil.disk_usage(device)
        if not 16 * MIB <= capacity.free <= capacity.total <= 64 * MIB:
            raise RuntimeError(f"unexpected volume capacity {capacity}")
        with tempfile.TemporaryDirectory(dir=device) as path:
            directory = Path(path)
            with (directory / "filler").open("xb") as filler:
                remaining = capacity.free - MIB
                while remaining > 0:
                    remaining -= filler.write(os.urandom(min(remaining, MIB)))
                filler.flush()
                os.fsync(filler.fileno())
            free = shutil.disk_usage(device).free
            print("S067 volume capacity/free bytes", capacity.total, free, flush=True)
            if not 0 < free < 2 * MIB:
                raise RuntimeError("insufficient pressure")
            exercise(executable, "source::persistence::tests::full_volume", directory)


if __name__ == "__main__":
    main()
