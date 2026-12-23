import express from "express";
import { createServer } from "node:http";
import { httpServerHandler } from "cloudflare:node";
import { env } from "cloudflare:workers";

const app = express();
app.use(express.json());

// routes here, all under /api/

createServer(app).listen(8080);
export default httpServerHandler({ port: 8080 });
