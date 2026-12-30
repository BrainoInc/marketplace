/**
 * Model capability contracts are provider-neutral and versioned independently.
 * A plugin owns provider choices such as model names, credentials and endpoints;
 * Braino sends only these canonical requests and accepts only these responses.
 */
export declare const MODEL_CAPABILITY_CONTRACT_VERSIONS: {
    readonly "chat.complete": 1;
    readonly "embedding.embed": 1;
};
export type ModelCapabilityName = keyof typeof MODEL_CAPABILITY_CONTRACT_VERSIONS;
export type ChatRole = "system" | "user" | "assistant" | "tool";
export interface ChatMessage {
    role: ChatRole;
    content: string;
}
export interface ChatCompleteRequest {
    messages: readonly ChatMessage[];
    responseSchema?: Readonly<Record<string, unknown>>;
}
export interface ChatCompleteResponse {
    content: string;
    model: string;
}
export interface ChatCompleteCapability {
    complete(input: ChatCompleteRequest): Promise<ChatCompleteResponse>;
}
export type EmbeddingInputType = "document" | "query";
export interface EmbeddingRequest {
    inputs: readonly string[];
    inputType?: EmbeddingInputType;
}
export interface EmbeddingResponse {
    model: string;
    dimensions: number;
    vectors: readonly (readonly number[])[];
}
export interface EmbeddingCapability {
    embed(input: EmbeddingRequest): Promise<EmbeddingResponse>;
}
export interface ModelCapabilityContracts {
    "chat.complete": {
        input: ChatCompleteRequest;
        output: ChatCompleteResponse;
    };
    "embedding.embed": {
        input: EmbeddingRequest;
        output: EmbeddingResponse;
    };
}
export type ModelCapabilityInput<K extends ModelCapabilityName> = ModelCapabilityContracts[K]["input"];
export type ModelCapabilityOutput<K extends ModelCapabilityName> = ModelCapabilityContracts[K]["output"];
export declare class PluginContractError extends Error {
    readonly direction: "input" | "output";
    constructor(message: string, direction: "input" | "output");
}
export declare function parseModelCapabilityInput<K extends ModelCapabilityName>(capability: K, value: unknown): ModelCapabilityInput<K>;
export declare function parseModelCapabilityOutput<K extends ModelCapabilityName>(capability: K, value: unknown, request: ModelCapabilityInput<K>): ModelCapabilityOutput<K>;
