import { beforeEach, describe, expect, it, vi } from 'vitest'

// A stand-in for discord.js that counts logins and connections, so no real bot ever connects.
const live = { logins: 0, connected: 0, failNext: false }
vi.mock('discord.js', () => {
  class Client {
    uptime = 1
    async login() {
      live.logins++
      if (live.failNext) {
        live.failNext = false
        throw new Error('bad token')
      }
      live.connected++
    }
    async destroy() {
      live.connected = Math.max(0, live.connected - 1)
    }
    on() {}
  }
  return { Client, IntentsBitField: { Flags: {} } }
})
vi.mock('../../server/integrations/discordBot/src/handlers/eventHandler', () => ({ default: () => {} }))

async function freshService() {
  vi.resetModules()
  return import('../../server/services/discordBotService')
}

describe('Discord bot: one bot at a time', () => {
  beforeEach(() => {
    Object.assign(live, { logins: 0, connected: 0, failNext: false })
    process.env.DISCORD_BOT_TOKEN = 'test-token'
  })

  it('the boot plugin and the Start button share the same bot', async () => {
    const service = await freshService()
    const plugin = (await import('../../server/plugins/discordBot')).default
    await plugin()
    expect(service.getBotStatus().status).toBe('running')
    expect((await service.startDiscordBot()).success).toBe(false)
    expect(live.connected).toBe(1)
    await service.stopDiscordBot()
    expect(live.connected).toBe(0)
  })

  it('two starts at the same moment log in once', async () => {
    const service = await freshService()
    await Promise.all([service.startDiscordBot(), service.startDiscordBot()])
    expect(live.logins).toBe(1)
    expect(live.connected).toBe(1)
  })

  it('a failed login leaves no connection and can be retried', async () => {
    const service = await freshService()
    live.failNext = true
    expect((await service.startDiscordBot()).success).toBe(false)
    expect(service.getBotStatus().status).toBe('error')
    expect(live.connected).toBe(0)
    expect((await service.startDiscordBot()).success).toBe(true)
    expect(live.connected).toBe(1)
  })

  it('Restart after a failed start starts the bot', async () => {
    const service = await freshService()
    live.failNext = true
    await service.startDiscordBot()
    expect((await service.restartDiscordBot()).success).toBe(true)
    expect(service.getBotStatus().status).toBe('running')
    expect(live.connected).toBe(1)
  })

  it('without a token nothing starts and nothing throws', async () => {
    delete process.env.DISCORD_BOT_TOKEN
    delete process.env.TOKEN
    const service = await freshService()
    expect((await service.startDiscordBot()).success).toBe(false)
    expect(live.logins).toBe(0)
  })
})
