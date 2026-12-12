#!/bin/python3
from flask import Flask
from app import app
import login
import ai
import db

@app.route('/')
def hello_world():
    return 'Hello World'

@app.route("/foo")
def foo():
    return "can foo now\n" 

if __name__=='__main__':
    app.run()
