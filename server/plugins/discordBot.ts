/**
 * Purpose
 * Provide the discord bot logic used by other parts of ESA.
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
import { startDiscordBot } from '#server/services/discordBotService'

// Starts the Discord bot when the server boots, through the same service that
// /api/discord/start|stop|restart use, so Stop really stops it and Start can't add a second one.
// Without DISCORD_BOT_TOKEN (or TOKEN) the service logs a warning and the app runs without a bot.
export default async () => {
  await startDiscordBot()
}
