/** The contract version Braino implements for every public plugin capability. */
export const PLUGIN_CAPABILITY_CONTRACT_VERSIONS = {
    "source.pull": 1,
    "event.receive": 1,
    "email.send": 1,
    "team_chat.connect": 1,
    "team_chat.send": 1,
    "embedding.embed": 1,
    "chat.complete": 1,
    "scm.request": 1,
    "scm.check.publish": 1,
    "scm.review.reject": 1,
};
export const PLUGIN_CAPABILITIES = Object.freeze(Object.keys(PLUGIN_CAPABILITY_CONTRACT_VERSIONS));
