import json

from flask import g, request, jsonify
from groq import Groq
from app import app
import db
import io
import os
import uuid
import zipfile

MODEL = "openai/gpt-oss-120b"

MENTOR_SYSTEM = (
    "You are a supportive programming mentor for a university 'Fundamentals of Programming' lab. "
    "A student is writing their solution in the editor. Review their current code against the "
    "homework statement, encourage progress, point out concrete mistakes, and ask short guiding "
    "questions. Never reveal the full solution.\n"
    "Reply with ONLY a single JSON object (no markdown, no commentary) in this exact shape:\n"
    '{"status":"good|hint|error","message":"one short sentence","hint":"one guiding question",'
    '"lines":[1-based line numbers to check],"complete":true|false}\n'
    'Rules: status "good" means the code so far is correct, "hint" means a small nudge helps, '
    '"error" means there is a real mistake. "lines" lists the student-code line numbers to look at '
    '(empty unless there is a specific line). "complete" is true only when the solution fully '
    "satisfies the homework and needs no further changes."
)


@app.route("/new_chat", methods=["POST"])
def new_chat():
    user_id = g.user.id
    client = init_ai_connection()
    chat_id = str(uuid.uuid4())
    db.store_ai(user_id, chat_id, client)
    return jsonify({"status": "ok", "chat_id": chat_id})


@app.route("/prompt", methods=["POST"])
def prompt():
    data = request.get_json(silent=True) or {}
    chat_id = data.get("chat_id")
    user_prompt = data.get("prompt")
    if chat_id is None or user_prompt is None:
        return jsonify({"error": "chat_id and prompt are required"}), 400
    if db.owner_of(chat_id) != g.user.id:
        return jsonify({"error": "chat not found"}), 404
    client = db.get_ai(chat_id)
    if client is None:
        return jsonify({"error": "unknown chat_id, call /new_chat first"}), 404
    return jsonify({"response": ask_ai(client, user_prompt)})


@app.route("/zip_prompt", methods=["POST"])
def zip_prompt_route():
    user_id = g.user.id
    zip_file = request.files.get("zip")
    if not user_id or zip_file is None:
        return jsonify({"error": "user_id and zip are required"}), 400
    return jsonify(zip_prompt(zip_file, user_id))


def zip_prompt(zip_file, user_id):
    client = init_ai_connection()
    chat_id = str(uuid.uuid4())
    db.store_ai(user_id, chat_id, client)
    results = []
    with zipfile.ZipFile(io.BytesIO(zip_file.read())) as archive:
        for name in archive.namelist():
            if name.endswith("/"):
                continue
            text = archive.read(name).decode("utf-8", errors="replace")
            results.append({"file": name, "response": ask_ai(client, text)})
    return {"chat_id": chat_id, "results": results}


@app.route("/mentor/review", methods=["POST"])
def mentor_review():
    data = request.get_json(silent=True) or {}
    homework = data.get("homework")
    code = data.get("code")
    revision = data.get("revision")
    if not isinstance(homework, str) or not isinstance(code, str) or not isinstance(revision, int):
        return jsonify({"error": "homework, code, and revision are required"}), 400
    if not code.strip():
        return jsonify({"error": "code is empty"}), 400
    try:
        review = review_code(init_ai_connection(), homework[:12000], code)
    except Exception:
        response = jsonify({"error": "The mentor is unavailable. Please retry shortly."})
        response.status_code = 503
        response.headers["Retry-After"] = "30"
        return response
    return jsonify({"review": review, "revision": revision})


def review_code(client, homework, code):
    completion = client.chat.completions.create(
        messages=[
            {"role": "system", "content": MENTOR_SYSTEM},
            {"role": "user", "content": f"Homework statement:\n{homework}\n\nStudent's current code:\n{code}"},
        ],
        model=MODEL,
    )
    return normalize_review(completion.choices[0].message.content, len(code.splitlines()))


def extract_json(content):
    try:
        return json.loads(content)
    except (json.JSONDecodeError, TypeError):
        start, end = content.find("{"), content.rfind("}")
        if start != -1 and end > start:
            try:
                return json.loads(content[start:end + 1])
            except (json.JSONDecodeError, TypeError):
                return None
    return None


def normalize_review(content, line_count):
    data = extract_json(content) or {}
    status = data.get("status") if data.get("status") in ("good", "hint", "error") else "hint"
    message = str(data.get("message", "")).strip()[:180] or "Keep going, you're on the right track."
    hint = str(data.get("hint", "")).strip()[:320]
    if status != "good" and not hint:
        hint = "What could you adjust to get closer to the expected result?"
    lines = data.get("lines")
    lines = ([n for n in lines if isinstance(n, int) and 1 <= n <= line_count]
             if isinstance(lines, list) else [])
    lines = list(dict.fromkeys(lines))[:3]
    complete = data.get("complete") is True and status == "good" and not lines
    return {"status": status, "message": message, "hint": hint, "lines": lines, "complete": complete}


def init_ai_connection():
    api_key = os.environ.get("GROQ_API_KEY")
    client = Groq(api_key=api_key)
    return client


def ask_ai(client, user_prompt):
    chat_completion = client.chat.completions.create(
        messages=[
            {
                "role": "user",
                "content": user_prompt,
            }
        ],
        model=MODEL,
    )
    return chat_completion.choices[0].message.content
