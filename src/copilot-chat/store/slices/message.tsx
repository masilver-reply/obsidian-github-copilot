import { StateCreator } from "zustand";
import { Notice } from "obsidian";
import CopilotPlugin from "../../../main";
import { sendMessage } from "../../api/sendMessage";

export interface MessageData {
	id: string;
	content: string;
	role: "user" | "assistant" | "system";
	timestamp: number;
	linkedNotes?: {
		path: string;
		filename: string;
		content: string;
	}[];
}

export interface ModelOption {
	label: string;
	value: string;
}

export interface MessageSlice {
	messages: MessageData[];
	isLoading: boolean;
	error: string | null;
	selectedModel: ModelOption;
	availableModels: ModelOption[];

	initMessageService: (plugin: CopilotPlugin | undefined) => void;
	sendMessage: (
		plugin: CopilotPlugin | undefined,
		apiMessage: string,
		displayMessage?: string,
		linkedNotes?: { path: string; filename: string; content: string }[],
	) => Promise<void>;
	clearMessages: () => void;
	setSelectedModel: (
		plugin: CopilotPlugin | undefined,
		model: ModelOption,
	) => void;
}

export const defaultModels: ModelOption[] = [
	{ label: "GPT-4o", value: "gpt-4o-2024-08-06" },
	{ label: "GPT-4.1", value: "gpt-4.1-2025-04-14" },
	{ label: "GPT-5", value: "gpt-5" },
	{ label: "GPT-5-mini", value: "gpt-5-mini" },
	{ label: "GPT-5.2", value: "gpt-5.2" },
	{ label: "Claude Haiku 4.5", value: "claude-haiku-4.5" },
	{ label: "Claude Sonnet 4", value: "claude-sonnet-4" },
	{ label: "Claude Sonnet 4.5", value: "claude-sonnet-4.5" },
	{ label: "Gemini 2.5 Pro", value: "gemini-2.5-pro" },
	{ label: "Gemini 3 Pro", value: "gemini-3-pro-preview" },
	{ label: "Gemini 3 Flash", value: "gemini-3-flash-preview" },
];

export const createMessageSlice: StateCreator<
	any, // We use any here as we'll properly type it in the store.ts
	[],
	[],
	MessageSlice
> = (set, get) => ({
	messages: [],
	isLoading: false,
	error: null,
	selectedModel: defaultModels[0],
	availableModels: defaultModels,

	initMessageService: (plugin: CopilotPlugin | undefined) => {
		if (plugin && plugin.settings.chatSettings) {
			const { selectedModel } = plugin.settings.chatSettings;
			if (selectedModel) {
				set({ selectedModel });
			}
		}
	},
	sendMessage: async (
		plugin: CopilotPlugin | undefined,
		apiMessage: string,
		displayMessage?: string,
		linkedNotes?: { path: string; filename: string; content: string }[],
	) => {
		if (!get().isAuthenticated) {
			new Notice("You need to be authenticated to send messages");
			return;
		}

		const notes = linkedNotes || [];

		const userMessage: MessageData = {
			id: Date.now().toString(),
			content: displayMessage || apiMessage,
			role: "user",
			timestamp: Date.now(),
			linkedNotes: notes.length > 0 ? notes : undefined,
		};

		let activeConversationId = get().activeConversationId;

		if (!activeConversationId) {
			activeConversationId = get().createConversation(
				plugin,
				get().selectedModel,
			);
		}

		get().addMessageToConversation(activeConversationId, userMessage);

		set((state: MessageSlice) => ({
			messages: [...state.messages, userMessage],
			isLoading: true,
			error: null,
		}));

		try {
			const pat = await get().checkAndRefreshToken(plugin);

			if (!pat) {
				throw new Error("Failed to get a valid access token");
			}

			// Build the prompt, appending any linked note content
			let prompt = apiMessage;
			if (notes.length > 0) {
				const linkedNotesText = notes
					.map(
						(note) =>
							`\n\nReferenced content from [[${note.filename}]]:\n${note.content}`,
					)
					.join("\n\n");
				prompt = `${apiMessage}${linkedNotesText}`;
			}

			const systemPrompt = plugin?.settings.systemPrompt;

			const response = await sendMessage(
				pat,
				activeConversationId,
				prompt,
				get().selectedModel.value,
				systemPrompt,
			);

			if (response.content) {
				const assistantMessage: MessageData = {
					id: response.id || Date.now().toString() + "-assistant",
					content: response.content,
					role: "assistant",
					timestamp: Date.now(),
				};

				get().addMessageToConversation(
					activeConversationId,
					assistantMessage,
				);

				set((state: MessageSlice) => ({
					messages: [...state.messages, assistantMessage],
					isLoading: false,
				}));

				if (plugin) {
					get().saveConversations(plugin);
				}
			}
		} catch (error) {
			console.error("Error sending message:", error);
			set({
				error:
					error instanceof Error
						? error.message
						: "Failed to send message",
				isLoading: false,
			});
			new Notice("Failed to get a response from GitHub Copilot");
		}
	},

	clearMessages: () => {
		set({
			messages: [],
			error: null,
		});

		const plugin = get().plugin;
		if (plugin) {
			get().createConversation(plugin, get().selectedModel);
		}
	},

	setSelectedModel: (
		plugin: CopilotPlugin | undefined,
		model: ModelOption,
	) => {
		set({
			selectedModel: model,
		});

		if (plugin) {
			if (!plugin.settings.chatSettings) {
				plugin.settings.chatSettings = {
					deviceCode: null,
					pat: null,
					selectedModel: model,
				};
			} else {
				plugin.settings.chatSettings.selectedModel = model;
			}

			plugin.saveData(plugin.settings).catch((error) => {
				console.error("Failed to save selected model:", error);
			});
		}
	},
});
