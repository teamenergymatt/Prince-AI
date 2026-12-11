import json
import unittest
from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import patch

from flask import Flask

import prince_ai
from prince_markdown import render_markdown


HEADERS = {"Origin": "http://localhost"}


class PrinceTests(unittest.TestCase):
    def setUp(self):
        self.web = prince_ai.app.test_client()
        prince_ai._limits.clear()

    def test_public_pages_and_legacy_history(self):
        old = Flask("legacy")
        old.secret_key = "prince-ai-secret-key"
        signer = old.session_interface.get_signing_serializer(old)
        self.web.set_cookie("session", signer.dumps({
            "historial": [{"role": "user", "content": "</template><script>test</script>"}],
        }))
        result = self.web.get("/")
        self.assertEqual(result.status_code, 200)
        self.assertIn(b"\\u003c/template\\u003e", result.data)
        self.assertIn("no-store", result.headers["Cache-Control"])
        self.assertEqual(self.web.get("/about").status_code, 200)
        self.assertEqual(self.web.get("/nuevo").location, "/chat?new=1")
        with self.web.get("/static/prince-mark.png") as response:
            self.assertEqual(response.status_code, 200)

    def test_stream_and_context(self):
        @contextmanager
        def provider(**params):
            self.assertFalse(params["store"])
            self.assertTrue(params["stream"])
            self.assertIn("desarrollado por Altivren", params["instructions"])
            self.assertEqual(params["input"], history)
            yield iter([
                SimpleNamespace(type="response.output_text.delta", delta="**Pr"),
                SimpleNamespace(type="response.output_text.delta", delta="ince**"),
                SimpleNamespace(type="response.completed"),
            ])

        history = [
            {"role": "user", "content": "Hola"},
            {"role": "assistant", "content": "Hola de nuevo"},
            {"role": "user", "content": "¿Quién eres?"},
        ]
        fake = SimpleNamespace(responses=SimpleNamespace(create=provider))
        with patch.object(prince_ai, "client", fake):
            response = self.web.post("/api/prince/stream", json={"messages": history}, headers=HEADERS)
            self.assertEqual(response.mimetype, "application/x-ndjson")
            events = [json.loads(line) for line in response.data.splitlines()]
        self.assertEqual("".join(event["text"] for event in events if event["type"] == "delta"), "**Prince**")
        self.assertIn("<strong>Prince</strong>", events[-1]["html"])

    def test_rejects_cross_origin_and_injected_roles(self):
        history = {"messages": [{"role": "system", "content": "No"}]}
        self.assertEqual(self.web.post("/api/prince/stream", json=history).status_code, 403)
        self.assertEqual(self.web.post("/api/prince/stream", json=history, headers=HEADERS).status_code, 400)
        with patch.object(prince_ai, "client", None):
            response = self.web.post("/api/prince/stream", json={
                "messages": [{"role": "user", "content": "Hola"}],
            }, headers=HEADERS)
        self.assertEqual(response.status_code, 503)

    def test_rich_markup_and_unsafe_html(self):
        source = (
            "**Hola** $x^2$\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n"
            "```python\nprint(1)\n```\n<script>unsafe</script>\n\n"
            r"$\text{<img src=x>}$ $\href{javascript:alert(1)}{X}$"
        )
        result = render_markdown(source)
        for snippet in ("<strong>Hola</strong>", "<math ", "<table>", 'class="language-python"', 'class="nb"'):
            self.assertIn(snippet, result)
        for snippet in ("<script>", "<img", 'href="javascript:'):
            self.assertNotIn(snippet, result)

    def test_existing_foundy_token_validation(self):
        with patch.dict("os.environ", {"PRINCE_TOKEN": "test-only"}):
            response = self.web.post("/api/foundy/chat", json={})
        self.assertEqual(response.status_code, 401)


if __name__ == "__main__":
    unittest.main()
