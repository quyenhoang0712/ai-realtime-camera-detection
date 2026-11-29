"""Repair the platform metadata of the official MediaPipe 0.10.31 ARM64 wheel."""

import base64
import csv
import hashlib
import io
import platform
import sys
import tempfile
from importlib.metadata import distribution
from pathlib import Path


def replace_file(path: Path, contents: bytes) -> None:
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as temporary:
        temporary_path = Path(temporary.name)
        try:
            temporary.write(contents)
            temporary.close()
            temporary_path.chmod(path.stat().st_mode & 0o777)
            temporary_path.replace(path)
        finally:
            temporary_path.unlink(missing_ok=True)


def main() -> None:
    if sys.prefix == sys.base_prefix or (platform.system(), platform.machine()) != ("Darwin", "arm64"):
        raise SystemExit("Chạy lệnh bằng Python trong .venv trên Mac Apple Silicon.")

    package = distribution("mediapipe")
    if package.version != "0.10.31":
        return

    wheel_entry = "mediapipe-0.10.31.dist-info/WHEEL"
    wheel = package.locate_file(wheel_entry)
    if not wheel.resolve().is_relative_to(Path(sys.prefix).resolve()):
        raise SystemExit("Tệp metadata của MediaPipe nằm ngoài môi trường ảo.")
    original = wheel.read_bytes()
    incorrect_tag = b"Tag: cp39-cp39-linux_x86_64"
    if incorrect_tag not in original.splitlines():
        return

    library = package.locate_file("mediapipe/tasks/c/libmediapipe.dylib")
    with library.open("rb") as binary:
        # Mach-O 64-bit magic and ARM64 CPU type in little-endian order.
        if binary.read(8) != bytes.fromhex("cffaedfe0c000001"):
            raise SystemExit("Tệp MediaPipe không phải thư viện Mach-O ARM64.")

    corrected = original.replace(incorrect_tag, b"Tag: py3-none-macosx_11_0_arm64")
    checksum = base64.urlsafe_b64encode(hashlib.sha256(corrected).digest()).rstrip(b"=").decode("ascii")
    record = wheel.with_name("RECORD")
    output = io.StringIO()
    writer = csv.writer(output, lineterminator="\n")
    with record.open(newline="", encoding="utf-8") as original_record:
        for row in csv.reader(original_record):
            if row and row[0] == wheel_entry:
                row = [wheel_entry, f"sha256={checksum}", str(len(corrected))]
            writer.writerow(row)
    replace_file(record, output.getvalue().encode("utf-8"))
    replace_file(wheel, corrected)
    print("Đã sửa nhãn wheel của MediaPipe 0.10.31 cho macOS ARM64.")


if __name__ == "__main__":
    main()
