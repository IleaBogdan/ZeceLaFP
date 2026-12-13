#!/bin/python3
import os
from app import app
import login
import ai
import documents
import labs
import mentor
import practice
import db

@app.route('/')
def hello_world():
    return 'Hello World'

@app.route("/foo")
def foo():
    return "can foo now\n" 

@app.route("/health")
def health():
    return "ok"

if __name__=='__main__':
    app.run(host="127.0.0.1", port=int(os.environ.get("PORT", "5001")))
