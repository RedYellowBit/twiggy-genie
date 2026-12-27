import express from "express";
import { app, errorHandler } from "../server/http.js";
import { registerMcp } from "../server/mcp.js";
import { registerAgent } from "../server/agent.js";
registerMcp();
registerAgent();
app.use(express.static("dist"));
app.use(errorHandler);
export default app;
