from flask import request, jsonify
from groq import Groq
from app import app
import db
import io
import os
import uuid
import zipfile


@app.route("/new_chat", methods=["GET"])
def new_chat():
    user_id = request.args.get("user_id")
    if user_id is None:
        return jsonify({"error": "user_id is required"}), 400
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
    client = db.get_ai(chat_id)
    if client is None:
        return jsonify({"error": "unknown chat_id, call /new_chat first"}), 404
    return jsonify({"response": ask_ai(client, user_prompt)})


@app.route("/zip_prompt", methods=["POST"])
def zip_prompt_route():
    user_id = request.form.get("user_id")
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
        model="openai/gpt-oss-120b",
    )
    return chat_completion.choices[0].message.content
