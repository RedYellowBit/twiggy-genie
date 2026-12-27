import express from "express";
import { app, errorHandler } from "../server/http.js";
app.use(express.static("dist"));
app.use(errorHandler);
export default app;
