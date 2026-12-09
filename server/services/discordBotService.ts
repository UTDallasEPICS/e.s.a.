/**
 * Purpose
 * Provide the discord bot service logic used by other parts of ESA.
 *
 * Inputs
 * - Values passed by callers and any configuration or records imported here.
 *
 * Outputs
 * - The values, types, or functions exported by this file.
 *
 * Pseudocode
 * Load the dependencies → define the file’s rules or helpers → expose them for other files to use.
 */
import { Client, IntentsBitField } from 'discord.js'
import eventHandler from '../integrations/discordBot/src/handlers/eventHandler'
import { setClient } from '../integrations/discordBot/src/utils/clientInstance'

// The one Discord bot this server runs. server/plugins/discordBot.ts starts it at boot and
// /api/discord/start|stop|restart control it, all through these functions, so there is never a
// second logged-in bot answering every event twice.
let botClient: Client | null = null
let botStatus: 'running' | 'stopped' | 'error' = 'stopped'
let botError: string | null = null
let starting: Promise<{ success: boolean; message: string }> | null = null
let tsRuntime: Promise<boolean> | null = null

// The bot's event files (server/integrations/discordBot/src/events) are .ts files loaded from disk
// at runtime, so a TypeScript loader has to be registered first. Tried once per server.
// Loads a package that may not be installed. A variable specifier keeps the bundler from trying to
// include it (a missing package must not break the build) and TypeScript from needing its types.
function optionalImport(name: string): Promise<any> {
  return import(/* @vite-ignore */ name)
}

async function tryRegister(): Promise<boolean> {
  const attempts: { name: string; loader: () => Promise<boolean> }[] = [
    {
      name: 'esbuild-register (dist/node)',
      loader: async () => {
        const mod = await optionalImport('esbuild-register/dist/node')
        if (mod && typeof mod.register === 'function') {
          mod.register({ extensions: ['.ts', '.tsx'] })
          return true
        }
        return false
      },
    },
    {
      name: 'esbuild-register (package)',
      loader: async () => {
        const mod = await optionalImport('esbuild-register')
        if (mod && typeof (mod as any).register === 'function') {
          ;(mod as any).register({ extensions: ['.ts', '.tsx'] })
          return true
        }
        return false
      },
    },
    {
      name: 'ts-node/esm',
      loader: async () => {
        await optionalImport('ts-node/esm')
        return true
      },
    },
    {
      name: 'ts-node/register',
      loader: async () => {
        await optionalImport('ts-node/register')
        return true
      },
    },
    {
      name: 'ts-node (programmatic)',
      loader: async () => {
        const mod = await optionalImport('ts-node')
        if (mod && typeof (mod as any).register === 'function') {
          ;(mod as any).register({ transpileOnly: true, skipProject: true })
          return true
        }
        return false
      },
    },
  ]

  for (const attempt of attempts) {
    try {
      const ok = await attempt.loader()
      if (ok) {
        console.log(`[DiscordBot] Registered TypeScript runtime via ${attempt.name}`)
        return true
      }
    } catch (err) {}
  }
  return false
}

function ensureTsRuntime() {
  tsRuntime ??= tryRegister()
    .catch(() => false)
    .then((ok) => {
      if (!ok) {
        console.warn(
          '[DiscordBot] No TypeScript runtime found, so .ts event handlers may not load. ' +
            'Install one (pnpm add -D esbuild-register) and restart the server.'
        )
      }
      return ok
    })
  return tsRuntime
}

export async function startDiscordBot(): Promise<{ success: boolean; message: string }> {
  if (botClient && botStatus === 'running') {
    return { success: false, message: 'Bot is already running' }
  }
  // Two Start clicks (or boot plus a click) at once share one start.
  if (starting) return starting
  starting = startOnce().finally(() => {
    starting = null
  })
  return starting
}

async function startOnce(): Promise<{ success: boolean; message: string }> {
  try {
    const token = process.env.DISCORD_BOT_TOKEN || process.env.TOKEN

    // If no token is present, do not throw — return a graceful failure so the
    // dev server can start without the Discord bot. Production should provide
    // the token and will start the bot as expected.
    if (!token) {
      const msg = 'DISCORD_BOT_TOKEN or TOKEN is not defined in environment variables'
      console.warn(`⚠️ [DiscordBot] ${msg} — skipping startup`)
      return { success: false, message: msg }
    }

    await ensureTsRuntime()
    botClient = new Client({
      intents: [
        IntentsBitField.Flags.Guilds,
        IntentsBitField.Flags.GuildMembers,
        IntentsBitField.Flags.GuildMessages,
        IntentsBitField.Flags.MessageContent,
      ],
    })

    eventHandler(botClient)
    setClient(botClient)

    await botClient.login(token)

    botStatus = 'running'
    botError = null

    console.log('✅ SCIPE Discord bot started successfully')
    return { success: true, message: 'Bot started successfully' }
  } catch (error) {
    botStatus = 'error'
    botError = error instanceof Error ? error.message : 'Unknown error'
    // Don't leave a half-started client holding a connection.
    await botClient?.destroy().catch(() => {})
    botClient = null
    console.error('❌ Error starting Discord bot:', error)
    return { success: false, message: `Failed to start bot: ${botError}` }
  }
}
export async function stopDiscordBot(): Promise<{ success: boolean; message: string }> {
  if (starting) await starting
  if (!botClient || botStatus === 'stopped') {
    return { success: false, message: 'Bot is not running' }
  }

  try {
    await botClient.destroy()
    botClient = null
    botStatus = 'stopped'
    botError = null

    console.log('🛑 SCIPE Discord bot stopped')
    return { success: true, message: 'Bot stopped successfully' }
  } catch (error) {
    botStatus = 'error'
    botError = error instanceof Error ? error.message : 'Unknown error'
    console.error('❌ Error stopping Discord bot:', error)
    return { success: false, message: `Failed to stop bot: ${botError}` }
  }
}

export async function restartDiscordBot(): Promise<{ success: boolean; message: string }> {
  const stopResult = await stopDiscordBot()
  // No bot to stop (never started, or the last start failed): just start one.
  if (stopResult.success || !botClient) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    return await startDiscordBot()
  }
  return stopResult
}

export function getBotStatus(): { status: string; error: string | null; uptime: number | null } {
  return {
    status: botStatus,
    error: botError,
    uptime: botClient?.uptime || null,
  }
}

export function getBotClient(): Client | null {
  return botClient
}
