import os
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().with_name(".env.local"))
load_dotenv(Path(__file__).resolve().with_name(".env"))

from flask import Flask
app=Flask("ZeceLaFP")

app.config["APP_ORIGIN"] = os.environ.get("APP_ORIGIN", "http://localhost:3000").rstrip("/")
app.config["MAX_CONTENT_LENGTH"] = 21 * 1024 * 1024  # 20 MB file plus multipart overhead
