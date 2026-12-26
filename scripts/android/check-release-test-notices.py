"""Verify notices inside the actual signed release instrumentation APK."""

import argparse
from pathlib import Path
from zipfile import ZipFile

NOTICE_ROOT = Path(__file__).resolve().parents[2] / "packaging/android/release-test-notices"


def verify_instrumentation_notices(apk: Path) -> None:
    expected = sorted(path for path in NOTICE_ROOT.iterdir() if path.is_file())
    if len(expected) != 5:
        raise ValueError("The release test notice inventory must contain exactly five files")
    with ZipFile(apk) as archive:
        for source in expected:
            name = "assets/" + source.name
            metadata = archive.getinfo(name)
            content = source.read_bytes()
            if metadata.file_size != len(content) or archive.read(name) != content:
                raise ValueError("Instrumentation notice bytes differ: " + name)
        for name in ("OFL-Courier-Prime.txt", "OFL-Noto-Sans-Hebrew.txt"):
            source = NOTICE_ROOT.parents[2] / "fixtures/pdf" / name
            if archive.read("assets/" + name) != source.read_bytes():
                raise ValueError("Embedded PDF test-font license differs: " + name)
        for fixture in ("docx/native/word-2013.docx", "odt/native/reader.odt"):
            source = NOTICE_ROOT.parents[2] / "fixtures" / fixture
            if archive.read("assets/" + source.name) != source.read_bytes():
                raise ValueError("Instrumentation fixture differs from source: " + fixture)
        journey_source = NOTICE_ROOT.parents[2] / "scripts/pdf-reading-journey.js"
        if archive.read("assets/pdf-reading-journey.js") != journey_source.read_bytes():
            raise ValueError("The packaged PDF reading journey differs from its exact source.")
    print("Release test notices, PDF font licenses and the actual PDF journey asset match source bytes.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--apk", required=True, type=Path)
    arguments = parser.parse_args()
    verify_instrumentation_notices(arguments.apk)
