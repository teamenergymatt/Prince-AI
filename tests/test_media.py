import io
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

from PIL import Image

from prince_ai import app
from prince_media import IMAGE_MODEL, VISION_MODEL


class MediaTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.env = patch.dict("os.environ", {"PRINCE_MULTIMODAL": "true",
                                             "PRINCE_MEDIA_LEDGER": self.folder.name + "/test.sqlite"})
        self.env.start()
        self.addCleanup(self.env.stop)
        self.sdk = Mock()
        self.sdk.images.generate.return_value = SimpleNamespace(data=[SimpleNamespace(b64_json="eA==")])
        self.sdk.images.edit.return_value = self.sdk.images.generate.return_value
        self.sdk.responses.create.return_value = SimpleNamespace(output_text="Resumen")
        client = patch("prince_ai.client", self.sdk)
        client.start()
        self.addCleanup(client.stop)
        self.web = app.test_client()

    def send(self, mode, prompt, files=()):
        return self.web.post("/api/prince/media", data={"mode":mode, "prompt":prompt, "files":list(files)},
                             content_type="multipart/form-data", headers={"Origin":"http://localhost"})

    def test_generation_and_duplicate(self):
        self.assertEqual(self.send("create", "Una montaña").json["image"], "eA==")
        self.assertEqual(self.sdk.images.generate.call_args.kwargs["model"], IMAGE_MODEL)
        self.assertEqual(self.send("create", "Una montaña").status_code, 429)
        self.sdk.images.generate.assert_called_once()

    def test_analysis_and_disabled_route(self):
        self.assertEqual(self.send("analyze", "Resume", [(io.BytesIO(b"Test"), "nota.txt")]).json["text"], "Resumen")
        self.assertEqual(self.sdk.responses.create.call_args.kwargs["model"], VISION_MODEL)
        with patch.dict("os.environ", {"PRINCE_MULTIMODAL": "false"}):
            self.assertEqual(self.send("create", "Paisaje").status_code, 503)
            self.assertNotIn(b'id="media-menu"', self.web.get("/").data)

    def test_real_image_validation_and_edit_dispatch(self):
        self.assertEqual(self.send("edit", "Cambia el cielo", [(io.BytesIO(b"bad"), "foto.jpg")]).status_code, 400)
        image = io.BytesIO()
        Image.new("RGB", (20, 20)).save(image, "PNG")
        image.seek(0)
        self.assertEqual(self.send("edit", "Cambia el cielo", [(image, "foto.png")]).status_code, 200)
        self.assertEqual(self.sdk.images.edit.call_args.kwargs["image"][2], "image/jpeg")
