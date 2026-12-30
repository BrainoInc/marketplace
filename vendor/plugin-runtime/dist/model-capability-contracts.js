import { PLUGIN_CAPABILITY_CONTRACT_VERSIONS } from "./capabilities.js";
/**
 * Model capability contracts are provider-neutral and versioned independently.
 * A plugin owns provider choices such as model names, credentials and endpoints;
 * Braino sends only these canonical requests and accepts only these responses.
 */
export const MODEL_CAPABILITY_CONTRACT_VERSIONS = {
    "chat.complete": PLUGIN_CAPABILITY_CONTRACT_VERSIONS["chat.complete"],
    "embedding.embed": PLUGIN_CAPABILITY_CONTRACT_VERSIONS["embedding.embed"],
};
export class PluginContractError extends Error {
    direction;
    constructor(message, direction) {
        super(message);
        this.direction = direction;
        this.name = "PluginContractError";
    }
}
function contractObject(value, label, direction) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new PluginContractError(`${label} must be an object.`, direction);
    }
    return value;
}
function exactKeys(value, allowed, label, direction) {
    const unknown = Object.keys(value).find((key) => !allowed.includes(key));
    if (unknown) {
        throw new PluginContractError(`${label} contains unknown field ${unknown}.`, direction);
    }
}
function usableText(value) {
    return typeof value === "string" && value.trim().length > 0;
}
function parseChatInput(value) {
    const input = contractObject(value, "Chat input", "input");
    exactKeys(input, ["messages", "responseSchema"], "Chat input", "input");
    if (!Array.isArray(input.messages) || input.messages.length === 0) {
        throw new PluginContractError("Chat messages must be a non-empty array.", "input");
    }
    const messages = input.messages.map((value, index) => {
        const message = contractObject(value, `Chat message ${index}`, "input");
        exactKeys(message, ["role", "content"], `Chat message ${index}`, "input");
        if (!["system", "user", "assistant", "tool"].includes(message.role)) {
            throw new PluginContractError(`Chat message ${index} role is invalid.`, "input");
        }
        if (!usableText(message.content)) {
            throw new PluginContractError(`Chat message ${index} content is invalid.`, "input");
        }
        return { role: message.role, content: message.content };
    });
    const responseSchema = input.responseSchema === undefined
        ? undefined
        : contractObject(input.responseSchema, "Chat responseSchema", "input");
    return {
        messages,
        ...(responseSchema ? { responseSchema } : {}),
    };
}
function parseEmbeddingInput(value) {
    const input = contractObject(value, "Embedding input", "input");
    exactKeys(input, ["inputs", "inputType"], "Embedding input", "input");
    if (!Array.isArray(input.inputs) ||
        input.inputs.length === 0 ||
        input.inputs.some((text) => !usableText(text))) {
        throw new PluginContractError("Embedding inputs must be non-empty strings.", "input");
    }
    if (input.inputType !== undefined &&
        input.inputType !== "document" &&
        input.inputType !== "query") {
        throw new PluginContractError("Embedding inputType is invalid.", "input");
    }
    return {
        inputs: input.inputs,
        ...(input.inputType ? { inputType: input.inputType } : {}),
    };
}
function parseChatOutput(value) {
    const output = contractObject(value, "Chat output", "output");
    exactKeys(output, ["content", "model"], "Chat output", "output");
    if (!usableText(output.content)) {
        throw new PluginContractError("Chat output content is invalid.", "output");
    }
    if (!usableText(output.model)) {
        throw new PluginContractError("Chat output model is invalid.", "output");
    }
    return { content: output.content, model: output.model };
}
function parseEmbeddingOutput(value, request) {
    const output = contractObject(value, "Embedding output", "output");
    exactKeys(output, ["model", "dimensions", "vectors"], "Embedding output", "output");
    if (!usableText(output.model)) {
        throw new PluginContractError("Embedding output model is invalid.", "output");
    }
    if (!Number.isInteger(output.dimensions) || Number(output.dimensions) < 1) {
        throw new PluginContractError("Embedding output dimensions are invalid.", "output");
    }
    if (!Array.isArray(output.vectors) || output.vectors.length !== request.inputs.length) {
        throw new PluginContractError("Embedding output vector count is invalid.", "output");
    }
    const dimensions = Number(output.dimensions);
    const vectors = output.vectors.map((value, index) => {
        if (!Array.isArray(value) || value.length !== dimensions) {
            throw new PluginContractError(`Embedding output vector ${index} dimensions are invalid.`, "output");
        }
        if (value.some((item) => typeof item !== "number" || !Number.isFinite(item))) {
            throw new PluginContractError(`Embedding output vector ${index} must contain finite numbers.`, "output");
        }
        return value;
    });
    return { model: output.model, dimensions, vectors };
}
export function parseModelCapabilityInput(capability, value) {
    return (capability === "chat.complete" ? parseChatInput(value) : parseEmbeddingInput(value));
}
export function parseModelCapabilityOutput(capability, value, request) {
    return (capability === "chat.complete"
        ? parseChatOutput(value)
        : parseEmbeddingOutput(value, request));
}
