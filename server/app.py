from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().with_name(".env.local"))
load_dotenv(Path(__file__).resolve().with_name(".env"))

from flask import Flask
app=Flask("ZeceLaFP")
