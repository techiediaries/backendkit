import { serve } from '../src/node-server.js'
import handler from './app.js'

serve(handler, { port: process.env.PORT ?? 3001 })
