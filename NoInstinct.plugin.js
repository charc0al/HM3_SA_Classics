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
	},
	{
		option: "no-loadout",
		image: "images/evergreen/scorescreen/hitman-debriefing-mission-won.png",
		key: "UI_CHALLENGES_CHARC0AL_NO_LOADOUT",
		event: "StashpointItemSpawn",
		namespace: "Charc0al.SilentAssassinNoLoadout",
		order: 3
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

function startedEmpty(value, contract) {
	if (!Array.isArray(value?.Loadout)) return false

	// The game adds 47's camera automatically. The Final Test also supplies
	// mandatory equipment. Allow only the quantities the contract requires.
	const camera = "f3f8ac31-195d-4701-9e7c-775d621a405a"
	const allowed = [camera, value.Disguise]
	for (const item of contract?.Data?.MandatoryLoadout ?? [])
		allowed.push(item.Properties?.RepositoryId)

	const remaining = allowed.filter(Boolean).map((id) => id.toLowerCase())
	return value.Loadout.every((item) => {
		const index = remaining.indexOf(item?.RepositoryId?.toLowerCase())
		if (index < 0) return false
		remaining.splice(index, 1)
		return true
	})
}

function trackLoadout(controller, ids) {
	const {
		contractSessions
	} = require("@peacockproject/core/eventHandler")

	function currentChallenge(session) {
		if (session?.gameVersion !== "h3") return
		for (const id of ids) {
			const progress = session.challengeContexts?.[id]
			if (progress?.state === "Start") return progress
		}
	}

	controller.hooks.newEvent.tap(plugin, (event, _, session) => {
		if (event.Name !== "ContractStart") return
		const progress = currentChallenge(session)
		if (!progress) return
		const contract = controller.resolveContract(
			session.contractId,
			"h3"
		)
		const empty = startedEmpty(event.Value, contract)
		if (empty) progress.context.StartedEmpty = true
		else progress.state = "Failure"
		log(
			LogLevel.INFO,
			`[No Loadout] Empty starting equipment slots: ${empty}`
		)
	})

	// Agency pickups and hidden stashes arrive on the separate metrics stream.
	// Match the exact session so a late report cannot fail a restarted mission.
	controller.hooks.newMetricsEvent.tap(plugin, (metric) => {
		if (metric.Name !== "StashpointItemSpawn") return
		const session = contractSessions.get(
			metric.Properties?.ContractSessionId
		)
		const progress = currentChallenge(session)
		if (!progress) return
		progress.state = "Failure"
		log(LogLevel.INFO, "[No Loadout] Smuggled item spawned.")
	})
}

function registerChallenges(service, variant, loadoutIds) {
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
		if (variant.option === "no-loadout") {
			loadoutIds.add(newId)
			const end = copy.Definition.States.Start.ContractEnd
			end.Condition = {
				$and: [{ $eq: ["$.StartedEmpty", true] }, end.Condition]
			}
		}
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
	const loadoutIds = new Set()
	if (nuts.some(({ option }) => option === "no-loadout"))
		trackLoadout(controller, loadoutIds)
	const register = () => {
		for (const variant of nuts)
			registerChallenges(
				controller.challengeService,
				variant,
				loadoutIds
			)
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
