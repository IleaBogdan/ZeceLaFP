import os
from supabase import create_client

_chats = {}
_supabase = None


def supabase():
    global _supabase
    if _supabase is None:
        _supabase = create_client(
            os.environ["SUPABASE_URL"],
            os.environ["SUPABASE_KEY"],
        )
    return _supabase


# --- users ---

def create_user(username, password_hash):
    res = supabase().table("users").insert({
        "username": username,
        "user_password_hashed": password_hash,
    }).execute()
    return res.data[0] if res.data else None


def get_user_by_username(username):
    res = supabase().table("users").select("*").eq("username", username).execute()
    return res.data[0] if res.data else None


# --- chats ---

def store_ai(user_id, chat_id, client):
    _chats[chat_id] = {"user_id": user_id, "client": client}
    supabase().table("chats").insert({
        "chat_id": chat_id,
        "user_id": user_id,
    }).execute()


def get_ai(chat_id):
    entry = _chats.get(chat_id)
    return entry["client"] if entry else None


def owner_of(chat_id):
    entry = _chats.get(chat_id)
    return entry["user_id"] if entry else None
