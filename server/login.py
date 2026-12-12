from flask import request, jsonify
from werkzeug.security import generate_password_hash, check_password_hash
from app import app
import db


@app.route("/register", methods=["POST"])
def register():
    data = request.get_json(silent=True) or {}
    username = data.get("username")
    password = data.get("password")
    if not username or not password:
        return jsonify({"error": "username and password are required"}), 400
    if db.get_user_by_username(username) is not None:
        return jsonify({"error": "username already taken"}), 409
    user = db.create_user(username, generate_password_hash(password))
    if user is None:
        return jsonify({"error": "could not create user"}), 500
    return jsonify({"status": "ok", "user_id": user["user_id"]}), 201


@app.route("/login", methods=["POST"])
def login():
    data = request.get_json(silent=True) or {}
    username = data.get("username")
    password = data.get("password")
    if not username or not password:
        return jsonify({"error": "username and password are required"}), 400
    user = db.get_user_by_username(username)
    if user is None or not check_password_hash(user["user_password_hashed"], password):
        return jsonify({"error": "invalid username or password"}), 401
    return jsonify({"status": "ok", "user_id": user["user_id"]})
