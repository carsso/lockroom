import { createApp } from "vue";
import { createRouter, createWebHistory } from "vue-router";
import App from "./App.vue";
import { loadMe, session } from "./api";
import "./style.css";

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: () => import("./views/Home.vue") },
    { path: "/login", component: () => import("./views/Login.vue"), meta: { public: true } },
    { path: "/legal", component: () => import("./views/Legal.vue"), meta: { public: true } },
    { path: "/terms", component: () => import("./views/Terms.vue"), meta: { public: true } },
    { path: "/me", component: () => import("./views/MyData.vue") },
    { path: "/admin", component: () => import("./views/Admin.vue") },
    { path: "/guilds/:gid", component: () => import("./views/Guild.vue"), props: true },
    { path: "/guilds/:gid/panels/new", component: () => import("./views/PanelEditor.vue"), props: true },
    { path: "/guilds/:gid/panels/:panelId", component: () => import("./views/PanelEditor.vue"), props: true },
    { path: "/guilds/:gid/locks/:rest(.*)*", redirect: (to) => `/guilds/${to.params.gid}` },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach(async (to) => {
  if (!session.loaded) await loadMe();
  if (!to.meta.public && !session.me) return { path: "/login", query: { next: to.fullPath } };
  if (to.path === "/login" && session.me) return "/";
});

createApp(App).use(router).mount("#app");
