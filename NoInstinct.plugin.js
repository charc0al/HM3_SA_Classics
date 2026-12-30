const { createHash } = require("node:crypto")
const { log, LogLevel } = require("@peacockproject/core/loggingInterop")

const plugin = "Charc0al.SilentAssassinNoInstinct"
const activation = "Charc0alInstinctActivated"
const title = "UI_CHALLENGES_CHARC0AL_NO_INSTINCT_NAME"

function challengeId(sourceId) {
	const bytes = createHash("sha1").update(sourceId.replace(/-/g, ""), "hex").update(plugin).digest().subarray(0, 16)
	bytes[6] = (bytes[6] & 0x0f) | 0x50
	bytes[8] = (bytes[8] & 0x3f) | 0x80
	const hex = bytes.toString("hex")
	return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-")
}

function isSilentAssassin(source) {
	if (source.inGroup !== "classic" || source.Name === title || source.Definition?.Scope !== "session") 
		return false
	if (!source.Definition.States?.Start?.ContractEnd)
		return false
	return (
		/(?:^|_)SILENT_ASSASSIN(?:_DIFFICULTY_\w+)?_NAME$/i.test(source.Name) ||
		/^Silent Assassin$/i.test(source.Name) ||
		source.ImageName?.endsWith("/classics_normal_47_silent_assassin.jpg")
	)
}

function registerChallenges(service) {
	let added = 0
	for (const id of service.getChallengeIds("h3")) {
		const source = service.getChallengeById(id, "h3")
		if (!isSilentAssassin(source)) 
			continue
		const newId = challengeId(id)
		if (service.getChallengeById(newId, "h3")) 
			continue

		const copy = JSON.parse(JSON.stringify(source))
		copy.Id = newId
		copy.Name = title
		copy.Description = "UI_CHALLENGES_CHARC0AL_NO_INSTINCT_DESC"
		copy.Drops = []
		copy.OrderIndex = (source.OrderIndex ?? 10000) + 1
		for (const [name, state] of Object.entries(copy.Definition.States)) {
			if (name !== "Success" && name !== "Failure") state[activation] = { Transition: "Failure" }
		}
		service.registerChallenge(copy, source.inGroup, source.inLocation, "h3")
		added++
	}
	if (added) 
		log(LogLevel.INFO, `[No Instinct] Registered ${added} new Classics challenges.`)
}

module.exports = function NoInstinct(controller) {
	controller.hooks.serverStart.tap(plugin, () => {
		registerChallenges(controller.challengeService)
		controller.hooks.onUserLogin.tap(plugin, (version) => {
			if (version === "h3") 
				registerChallenges(controller.challengeService)
		})
	})

	let instinctUseSeen = false
	controller.hooks.newEvent.tap(plugin, (event) => {
		if (!instinctUseSeen && event.Name === activation) {
			instinctUseSeen = true
			log(LogLevel.INFO, "[No Instinct] First Instinct activation received by Peacock.")
		}
	})
}
