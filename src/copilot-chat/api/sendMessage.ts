import SDKService from "./SDKService";
import Logger from "../../helpers/Logger";

export interface SendMessageResponse {
	content: string;
	id: string;
}

/**
 * Send a message to GitHub Copilot via the GitHub Copilot SDK.
 * @param pat The GitHub Personal Access Token for authentication
 * @param conversationId The ID of the conversation (maps to an SDK session)
 * @param prompt The user prompt to send
 * @param model The model to use for the response
 * @param systemPrompt Optional system prompt configured for the session
 * @returns Promise with the response data
 * @throws Error if the SDK client or session fails
 */
export const sendMessage = async (
	pat: string,
	conversationId: string,
	prompt: string,
	model: string,
	systemPrompt?: string,
): Promise<SendMessageResponse> => {
	const result = await SDKService.getInstance().sendMessage(
		pat,
		conversationId,
		prompt,
		model,
		systemPrompt,
	);

	if (!result) {
		const error = new Error(
			"Failed to send message: Copilot SDK returned no response. " +
				"Ensure the Copilot CLI is installed and available in your PATH.",
		);
		Logger.getInstance().error(error.message);
		throw error;
	}

	return result;
};
