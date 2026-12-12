const BASE_URL = "http://127.0.0.1:5000";

async function test_get(path = "/") {
    const res = await fetch(BASE_URL + path);
    console.log("GET", path, res.status);
    console.log(await res.text());
}

async function test_post(path = "/prompt", body = {}) {
    const res = await fetch(BASE_URL + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    console.log("POST", path, res.status);
    console.log(await res.text());
}

async function main() {
    // await test_get("/new_chat?user_id=u");
    // await test_post("/prompt", { chat_id: "84986499-2ac5-4c09-ae85-4720177237ce", prompt: "give me a simple code for hello world in python" });
    await test_post("/register",body={username:"test",password:"parola"});
}

main();
