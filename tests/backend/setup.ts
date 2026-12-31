import { backendEnv, backendUrl } from "../local-backend";

if (!backendUrl)
  throw new Error("These tests need the local backend. Run `aws amplifygen3 local run` first.");
Object.assign(process.env, backendEnv);
