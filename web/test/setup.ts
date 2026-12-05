import { afterEach, beforeEach } from "vitest";
import { session } from "../src/api";
import { setLang } from "../src/i18n";
import { toasts } from "../src/toast";

beforeEach(() => {
  setLang("en");
  localStorage.clear();
  session.me = null;
  session.loaded = false;
  toasts.splice(0);
});

afterEach(() => {
  document.body.innerHTML = "";
});
