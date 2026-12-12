_chats = {}


def store_ai(user_id, chat_id, client):
    # adds the client to the entry in the db for the chat
    _chats[chat_id] = {"user_id": user_id, "client": client}


def get_ai(chat_id):
    entry = _chats.get(chat_id)
    return entry["client"] if entry else None


def owner_of(chat_id):
    entry = _chats.get(chat_id)
    return entry["user_id"] if entry else None
