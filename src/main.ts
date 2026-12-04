import './composables/brand' // must be first: stamps data-brand on <html> before anything reads it
import { createApp } from 'vue'
import './styles/base.css'
import App from './App.vue'

createApp(App).mount('#app')
