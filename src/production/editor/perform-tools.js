// The agent tools of the live avatar's performance, as data: the page runs them (editor-perform.js) and the editor's
// MCP server offers them to agents outside it, forwarding each call to the open page. No DOM. `stages`: the production
// stages a tool serves (the guide lists it there).

export const PERFORM_TOOLS = Object.freeze([
  {
    name: 'robla_ui_avatar_mood',
    stages: [
      'S4',
      'S6',
      'S7',
    ],
    description: 'Show an emotion on the live avatar in the viewport (it switches to live mode): one of its moods, the engine\'s idle, listening, speaking, happy, hint and wrong and any the avatar adds. Returns the mood and the moods it has. robla_base_report tells which base emotions the rig really shows; take a screenshot (robla_ui_capture, target viewport) to see it.',
    inputSchema: {
      type: 'object',
      properties: {
        mood: {
          type: 'string',
          description: 'A mood of the avatar, such as happy, hint or wrong',
        },
      },
      required: ['mood'],
    },
  },
  {
    name: 'robla_ui_avatar_gesture',
    stages: [
      'S4',
      'S6',
      'S7',
    ],
    description: 'Play one of the live avatar\'s own gestures (gestures.custom in its avatar.json, an optional extension; robla_base_report lists them) in the viewport (it switches to live mode). Returns the gesture, its length in ms and the gestures the avatar has; take screenshots (robla_ui_capture, target viewport) while it plays to see it.',
    inputSchema: {
      type: 'object',
      properties: {
        gesture: {
          type: 'string',
          description: 'A gesture name of the avatar',
        },
      },
      required: ['gesture'],
    },
  },
  {
    name: 'robla_ui_avatar_speak',
    stages: [
      'S6',
      'S7',
    ],
    description: 'The live avatar speaks a phrase (robla_phrases_list: the character\'s own recorded lines, else the base phrases) with its recorded clip and aligned word times, as in a tour; optionally with an emotion. Resolves when it starts, with the phrase, its length, the base visemes it covers and heard: false when the browser refused to play sound (the mouth then follows the words silently). Speaking again stops the phrase in progress; stop: true only stops it.',
    inputSchema: {
      type: 'object',
      properties: {
        phrase: {
          type: 'string',
          description: 'A phrase id from robla_phrases_list',
        },
        mood: {
          type: 'string',
          description: 'An emotion to speak with (robla_ui_avatar_mood lists them)',
        },
        stop: {
          type: 'boolean',
          description: 'Stop the phrase in progress instead',
        },
      },
    },
  },
]);
