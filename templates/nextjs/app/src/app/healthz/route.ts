import { connection } from "next/server";

/** Liveness for the Docker HEALTHCHECK / orchestrators. Dynamic so it is never served from the build cache. */
export async function GET() {
	await connection();
	return Response.json({ status: "ok" });
}
