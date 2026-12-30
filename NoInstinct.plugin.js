const { createHash } = require("node:crypto")
const { log, LogLevel } = require("@peacockproject/core/loggingInterop")

const plugin = "Charc0al.SilentAssassinClassics"
const deez = [
	{
		option: "no-instinct",
		image: "images/challenges/profile_challenges/classics_all_s2_normal.jpg",
		key: "UI_CHALLENGES_CHARC0AL_NO_INSTINCT",
		event: "Charc0alInstinctActivated",
		namespace: "Charc0al.SilentAssassinNoInstinct",
		order: 1
	},
	{
		option: "no-ko",
		image: "images/challenges/profile_challenges/classics_all_s3_normal.jpg",
		key: "UI_CHALLENGES_CHARC0AL_NO_KO",
		event: "Pacify",
		namespace: "Charc0al.SilentAssassinNoKO",
		order: 2
	}
]

function challengeId(sourceId, namespace) {
	const bytes = createHash("sha1")
		.update(sourceId.replace(/-/g, ""), "hex")
		.update(namespace)
		.digest()
		.subarray(0, 16)
	bytes[6] = (bytes[6] & 0x0f) | 0x50
	bytes[8] = (bytes[8] & 0x3f) | 0x80
	const hex = bytes.toString("hex")
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		hex.slice(12, 16),
		hex.slice(16, 20),
		hex.slice(20)
	].join("-")
}

function isSilentAssassin(source) {
	if (
		source.inGroup !== "classic" ||
		deez.some(({ key }) => source.Name === key + "_NAME") ||
		source.Definition?.Scope !== "session"
	)
		return false
	if (!source.Definition.States?.Start?.ContractEnd) return false
	return (
		/(?:^|_)SILENT_ASSASSIN(?:_DIFFICULTY_\w+)?_NAME$/i.test(
			source.Name
		) ||
		/^Silent Assassin$/i.test(source.Name) ||
		source.ImageName?.endsWith(
			"/classics_normal_47_silent_assassin.jpg"
		)
	)
}

function registerChallenges(service, variant) {
	let added = 0
	for (const id of service.getChallengeIds("h3")) {
		const source = service.getChallengeById(id, "h3")
		if (!isSilentAssassin(source)) continue
		const newId = challengeId(id, variant.namespace)
		if (service.getChallengeById(newId, "h3")) continue

		const copy = JSON.parse(JSON.stringify(source))
		copy.Id = newId
		copy.Name = variant.key + "_NAME"
		copy.Description = variant.key + "_DESC"
		copy.ImageName = variant.image
		copy.Drops = []
		copy.OrderIndex = (source.OrderIndex ?? 10000) + variant.order
		for (const [name, state] of Object.entries(
			copy.Definition.States
		)) {
			if (name !== "Success" && name !== "Failure")
				state[variant.event] = { Transition: "Failure" }
		}
		service.registerChallenge(
			copy,
			source.inGroup,
			source.inLocation,
			"h3"
		)
		added++
	}
	if (added)
		log(
			LogLevel.INFO,
			`[${variant.option}] Registered ${added} new Classics challenges.`
		)
}

module.exports = function SilentAssassinChallenges(controller) {
	const options = controller.smf.lastDeploy.modOptions?.[plugin]
	const nuts = deez.filter(
		({ option }) => options?.[option]?.value ?? true
	)
	if (!nuts.length) return
	const register = () => {
		for (const variant of nuts)
			registerChallenges(controller.challengeService, variant)
	}
	controller.hooks.serverStart.tap(plugin, () => {
		register()
		controller.hooks.onUserLogin.tap(plugin, (version) => {
			if (version === "h3") register()
		})
	})

	const dangling = new Set(nuts.map(({ event }) => event))
	controller.hooks.newEvent.tap(plugin, (event) => {
		if (dangling.delete(event.Name)) {
			log(
				LogLevel.INFO,
				`[Silent Assassin Classics] First ${event.Name} event received.`
			)
		}
	})
}
