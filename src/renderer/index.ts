import { uiEvent, screenRoute } from './diagnostics';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import { language, localizedError, noun, tr } from './i18n';
import { router } from './router';
import App from './App.vue';
import './assets/main.css';

window.addEventListener('error', () => void uiEvent('window-error','error'));
window.addEventListener('unhandledrejection', () => void uiEvent('rejection','error'));
window.addEventListener('online', () => void uiEvent('online','ok'));
window.addEventListener('offline', () => void uiEvent('offline','warn'));
router.afterEach((to, _, failure) => {
  void uiEvent('route', failure ? 'cancel' : 'ok', { route: screenRoute(to.matched.at(-1)?.path) });
});
router.onError(() => void uiEvent('route-error','error'));
const app = createApp(App);
app.config.errorHandler = error => {
  void uiEvent('vue-error','error');
  console.error(error);
};
document.documentElement.lang = language.value;
app.config.globalProperties.$t = tr;
app.config.globalProperties.$error = localizedError;
app.config.globalProperties.$noun = noun;
app.use(createPinia());
app.use(router);
app.mount('#app');
