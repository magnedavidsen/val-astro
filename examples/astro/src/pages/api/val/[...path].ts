import type { APIRoute } from "astro";
import { valApiHandler } from "../../../val/val.server";

export const prerender = false;

export const ALL: APIRoute = (context) => valApiHandler(context);
