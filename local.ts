import app from "./api/index.js";
app.listen(Number(process.env.PORT ?? 3000), "127.0.0.1", () =>
  console.log("Twiggy http://127.0.0.1:" + (process.env.PORT ?? 3000)),
);
