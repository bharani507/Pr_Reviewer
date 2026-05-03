import './fetch-polyfill.js'

import * as core from '@actions/core'
import Groq from 'groq-sdk'
import * as optionsJs from './options.js'
import * as utils from './utils.js'

// Groq does not use conversationId/parentMessageId like chatgpt library.
// We maintain conversation history as a messages array instead.
export type Ids = {
  conversationHistory?: Groq.Chat.ChatCompletionMessageParam[]
}

export class Bot {
  private api: Groq | null = null

  private options: optionsJs.Options

  constructor(options: optionsJs.Options) {
    this.options = options
    if (process.env.GROQ_API_KEY) {
      this.api = new Groq({
        apiKey: process.env.GROQ_API_KEY
      })
    } else {
      const err =
        "Unable to initialize the Groq API, 'GROQ_API_KEY' environment variable is not available"
      throw new Error(err)
    }
  }

  chat = async (message: string, ids: Ids): Promise<[string, Ids]> => {
    let new_ids: Ids = {}
    let response = ''
    try {
      ;[response, new_ids] = await this.chat_(message, ids)
    } catch (e: any) {
      core.warning(`Failed to chat: ${e}, backtrace: ${e.stack}`)
    } finally {
      return [response, new_ids]
    }
  }

  private chat_ = async (message: string, ids: Ids): Promise<[string, Ids]> => {
    const start = Date.now()
    if (!message) {
      return ['', {}]
    }
    if (this.options.debug) {
      core.info(`sending to groq: ${message}`)
    }

    if (!this.api) {
      core.setFailed('The Groq API is not initialized')
      return ['', {}]
    }

    // Build conversation history
    const history: Groq.Chat.ChatCompletionMessageParam[] =
      ids.conversationHistory ?? []

    const messages: Groq.Chat.ChatCompletionMessageParam[] = [
      {role: 'system', content: this.options.system_message},
      ...history,
      {role: 'user', content: message}
    ]

    let response_text = ''
    try {
      const completion = await utils.retry(
        async () =>
          this.api!.chat.completions.create({
            model: this.options.groq_model,
            temperature: this.options.groq_model_temperature,
            messages
          }),
        [],
        this.options.groq_retries
      )

      const end = Date.now()
      core.info(`response: ${JSON.stringify(completion)}`)
      core.info(
        `groq chat completion (including retries) response time: ${
          end - start
        } ms`
      )

      response_text = completion.choices[0]?.message?.content ?? ''
    } catch (e: any) {
      core.info(`groq request failed: ${e}, backtrace: ${e.stack}`)
    }

    // remove the prefix "with " in the response
    if (response_text.startsWith('with ')) {
      response_text = response_text.substring(5)
    }
    if (this.options.debug) {
      core.info(`groq responses: ${response_text}`)
    }

    // Append this turn to conversation history
    const updated_history: Groq.Chat.ChatCompletionMessageParam[] = [
      ...history,
      {role: 'user', content: message},
      {role: 'assistant', content: response_text}
    ]

    return [response_text, {conversationHistory: updated_history}]
  }
}
