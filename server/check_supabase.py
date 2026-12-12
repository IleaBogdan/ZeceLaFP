"""Run with: python3 server/check_supabase.py (does not modify data)."""

import os
from pathlib import Path
import sys


def main():
    try:
        from dotenv import load_dotenv
        from postgrest.exceptions import APIError
        from httpx import RequestError
        from db import supabase
    except ModuleNotFoundError as error:
        print(f"Import failed: missing module {error.name!r}.")
        print(f"Python interpreter: {sys.executable}")
        if error.name and error.name.startswith("websockets.asyncio"):
            print('Upgrade websockets: python3 -m pip install --upgrade "websockets>=13,<16"')
        else:
            print("Install dependencies: python3 -m pip install python-dotenv supabase")
        return 1

    load_dotenv(Path(__file__).resolve().with_name(".env.local"))
    load_dotenv(Path(__file__).resolve().with_name(".env"))
    missing = [name for name in ("SUPABASE_URL", "SUPABASE_KEY") if not os.getenv(name)]
    if missing:
        print("Missing configuration: " + ", ".join(missing))
        print("Save these values in server/.env.local or server/.env, or export them in your terminal.")
        return 1

    try:
        supabase().table("users").select("user_id").limit(1).execute()
    except APIError as error:
        if error.code == "PGRST205":
            print("Supabase responded, but public.users was not found. Check server/schema.sql.")
        elif error.code == "42501":
            print("Supabase responded, but this key does not have permission to query public.users.")
        else:
            print("Supabase rejected the query. Check the URL, API key, and table permissions.")
        return 1
    except RequestError:
        print("Could not reach Supabase. Check the project URL, network, and project status.")
        return 1
    except Exception:
        # Exception messages can contain credentials or request details.
        print("Connection check failed. Check the URL/key format and installed Supabase package.")
        return 1

    print("SUCCESS: Supabase accepted a read query against public.users.")
    print("No data was changed or displayed. This does not verify write access or row visibility under RLS.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
