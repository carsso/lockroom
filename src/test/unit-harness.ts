// Unit tests share the integration harness setup (env + fake Discord) without needing a database.
import { config } from "./harness.js";

export { config };
const auth = await import("../web/auth.js");
export const safeNextOf = () => auth.safeNext;
