"""Make swebench 5.0.2's Modal evaluation work, also from Windows.

Three things are broken in the released package:
  * ModalSandboxRuntime.get_instance_image still reads setup_env_script /
    install_repo_script, which TestSpec no longer has (a TODO in the source).
    Every 5.x instance names a prebuilt SWE-bench image instead, so use it.
  * write_file uses Sandbox.open, the filesystem API Modal has switched off.
    Write through exec + stdin instead.
  * The remote function returns its log folder as a pathlib.Path; a Linux
    PosixPath cannot be rebuilt on Windows, so every result is lost. Send it
    as a string.

The remote function runs this same source (include_source=True), so patching
the installed file fixes both sides. Safe to run more than once.

    py -3.13 bench/patch_swebench_modal.py
"""

import importlib.util
import pathlib
import sys

MARK = "# vulgr-bench patch"

FIXES = [
    (
        "prebuilt image",
        "    def get_instance_image(test_spec: TestSpec) -> modal.Image:\n",
        f'''    def get_instance_image(test_spec: TestSpec) -> modal.Image:  {MARK}
        # The prebuilt SWE-bench image already holds the environment and the
        # repository at /testbed; add_python gives Modal a Python to run in.
        return modal.Image.from_registry(test_spec.image, add_python="3.11").workdir("/testbed/")

    @staticmethod
    def _unused_get_instance_image(test_spec: TestSpec) -> modal.Image:
''',
    ),
    (
        "write_file",
        '''    def write_file(self, file_path: str, content: str):
        self.sandbox.open(file_path, "w").write(content)
''',
        f'''    def write_file(self, file_path: str, content: str):  {MARK}
        p = self.sandbox.exec("bash", "-c", f'cat > "{{file_path}}"')
        p.stdin.write(content.encode())
        p.stdin.write_eof()
        p.stdin.drain()
        p.wait()
''',
    ),
    (
        "log_dir as str",
        "            log_dir=log_dir,\n",
        f"            log_dir=str(log_dir),  {MARK}\n",
    ),
    (
        "log_dir back to Path",
        "                    log_dir = result.log_dir\n",
        f"                    log_dir = Path(result.log_dir)  {MARK}\n",
    ),
]


def main() -> int:
    spec = importlib.util.find_spec("swebench.harness.modal_eval.run_evaluation_modal")
    if spec is None or spec.origin is None:
        print('swebench is not installed (pip install "swebench[modal]==5.0.2")')
        return 1
    path = pathlib.Path(spec.origin)
    src = path.read_text(encoding="utf-8")
    for name, old, new in FIXES:
        if new in src:
            print(f"  {name}: already patched")
        elif old in src:
            src = src.replace(old, new)
            print(f"  {name}: patched")
        else:
            print(f"  {name}: source not found, is this swebench 5.0.2? {path}")
            return 1
    path.write_text(src, encoding="utf-8")
    print(f"OK: {path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
