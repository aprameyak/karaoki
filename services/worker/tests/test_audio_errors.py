import shutil

import pytest

from worker.audio import MediaError, to_wav

pytestmark = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg not installed")


@pytest.mark.parametrize("name,data", [("bad.mp3", b"not audio"), ("empty.wav", b"")])
def test_malformed_input_is_rejected(tmp_path, name, data):
    src = tmp_path / name
    src.write_bytes(data)
    with pytest.raises(MediaError):
        to_wav(src, tmp_path / "out.wav")
