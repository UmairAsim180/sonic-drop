# SONICDROP — Project Guide

> **Tagline:** No Wi-Fi. No Bluetooth. Just sound.
>
> **Hackathon:** Kiroween 2026 — Frankenstein category  
> **Document purpose:** One shared source of truth for the team and any AI coding assistant working on SONICDROP.  
> **Status:** Project concept and initial folder structure agreed; implementation still needs to be built.

---

## 1. Project at a Glance

### What we are building

SONICDROP is a browser-based acoustic data-transfer application. It lets a user send a short text message from one nearby device to another by converting digital data into sound and decoding that sound through the receiving device's microphone.

The sender's device uses its speaker to transmit a sequence of carefully chosen tones. The receiver's device listens through its microphone, analyses the incoming audio, identifies the tones, reconstructs the transmitted bits, and displays the original text after checking the message for corruption.

### The core promise

Two nearby devices can exchange a short text message without using Wi-Fi, Bluetooth, NFC, or a cloud service for the actual message transfer.

The web application may need an internet connection the first time it is opened or deployed. Once both devices have loaded the app, the acoustic transfer itself must not send the message through the internet or a backend.

### Why this is a Frankenstein project

SONICDROP combines technologies that are not usually presented together in a normal web app:

1. **Digital communication:** text is converted into bytes and bits.
2. **Acoustic signal processing:** bits are represented by different sound frequencies.
3. **Browser audio technology:** a web browser's speaker and microphone become the transmitter and receiver.
4. **Communication protocols:** messages need framing, synchronization, integrity checks, and eventually acknowledgments.

The unusual part is not simply playing a sound. It is building a small communication system that transports real data through an acoustic channel.

### Who could use it

- People who need to pass a short message between nearby devices when normal wireless transfer is unavailable or inconvenient.
- Demonstrations and learning environments for digital communication and signal processing.
- Situations where a separate, low-bandwidth communication channel is useful.

Do not claim that SONICDROP is secure, private, or suitable for confidential information. Sound can be heard and recorded by people or devices nearby.

---

## 2. Product Scope: What We Must Build

### MVP — non-negotiable features

The first complete version must:

- Run in a modern browser on a laptop and a phone.
- Provide a **Send** mode and a **Receive** mode.
- Let the sender enter a short text message.
- Convert that message into a defined binary frame.
- Transmit the frame through the sender's speaker using Frequency-Shift Keying (FSK).
- Capture sound through the receiver's microphone after the user grants permission.
- Detect the transmitted frequencies and reconstruct the bit sequence.
- Recover the original text.
- Check the received frame with a CRC before marking the message as successfully received.
- Show clear states such as Ready, Listening, Transmitting, Received, and Transfer Failed.
- Work in a real laptop-to-phone or phone-to-laptop test, not only in a simulated interface.

### Features to consider only after the MVP works

- Automatic acknowledgment from receiver to sender.
- Automatic retransmission if an acknowledgment is not received.
- A simple transfer history stored locally in the browser.
- More detailed signal-strength and frequency visualizations.
- Optional pairing or device labels.

### Explicitly out of scope for this hackathon build

Do not spend time on these unless the core transfer is already stable:

- Arbitrary file, image, video, or document transfer.
- Long-distance communication.
- Large payloads or high-speed data transfer.
- Cloud messaging, user accounts, authentication, or a backend database.
- Training a machine-learning model.
- AI chat, AI-generated messages, or unrelated AI features.
- Custom hardware or a mobile app that must be installed from an app store.
- Claims of encryption, guaranteed privacy, or secure air-gapped communication.

**Scope rule:** A short message transferred reliably is better than a large feature list that does not work.

---

## 3. How the System Works

### Sender flow

1. The user opens SONICDROP on Device A and selects Send.
2. The user enters a short message.
3. The protocol module converts the text to UTF-8 bytes and creates a framed message.
4. The audio transmitter reads the frame bits in the agreed order.
5. The transmitter generates one sound frequency for a binary zero and another frequency for a binary one.
6. Device A plays the resulting tone sequence through its speaker.
7. The interface shows the transmission state and completion result.

### Receiver flow

1. The user opens SONICDROP on Device B and selects Receive.
2. The user deliberately starts listening and grants microphone permission.
3. The microphone captures the incoming audio.
4. The signal detector analyses the audio and estimates which FSK tone is present for each symbol interval.
5. The receiver converts the detected tones into bits.
6. The frame parser searches for the preamble and synchronization marker, then reads the header, payload, and checksum.
7. The protocol module checks the CRC.
8. If the CRC is valid, the receiver decodes the UTF-8 payload and displays the message as successfully received.
9. If the frame is incomplete or the CRC is invalid, the app must show a failure state rather than presenting corrupted data as a successful message.

### System overview

**Text → UTF-8 bytes → message frame → bits → FSK audio → speaker → air → microphone → frequency detection → bits → frame parsing → CRC validation → text**

---

## 4. Technical Decisions and Stack

Use the following stack unless an implementation problem makes a change necessary. Avoid changing frameworks during the final build window.

| Area | Technology | Responsibility |
|---|---|---|
| Application | React | User interface and application state |
| Language | TypeScript | Shared types and safer module boundaries |
| Build tool | Vite | Development server and production build |
| Styling | Tailwind CSS | Fast, consistent responsive styling |
| Audio generation | Web Audio API | Generate FSK tones through the speaker |
| Audio capture | MediaDevices API (`getUserMedia`) | Request microphone access and capture audio |
| Frequency analysis | Web Audio API `AnalyserNode` / FFT | Inspect the captured frequency spectrum |
| Data encoding | Custom FSK protocol | Convert bits into tones and tones back into bits |
| Integrity check | CRC-16 | Detect corrupted frames |
| Protocol unit tests | Vitest, if time allows | Test encoding, decoding, framing, and CRC without audio hardware |
| Hosting | Vercel or Netlify | Publish the web app over HTTPS for device testing |
| Collaboration | Git + GitHub | Source control, branches, issues, and pull requests |
| AI-assisted development | Kiro | Spec-driven planning and implementation; required for the hackathon |

### Important implementation notes

- Use browser-native audio APIs first. Do not add a large audio/DSP dependency unless there is a proven need.
- Use `AudioContext` and its audio nodes to generate the transmit signal.
- Use `getUserMedia` to request microphone access, then route the microphone stream into an analyser for frequency inspection.
- Request microphone access only after the user presses a clear **Start Listening** button. Always provide a **Stop Listening** action and visible listening status.
- Microphone access requires a secure context. Local development on `localhost` is suitable, but testing from a phone against a deployed site should use HTTPS.
- Browser and device behaviour can vary. Test the actual devices that will be used in the demo rather than relying only on desktop simulation.
- Do not assume the browser's analyser settings or the initial frequency values will work perfectly on every speaker and microphone. Tune them through real tests.

### Initial FSK experiment settings

Use these only as the first experiment, not as guaranteed final settings:

- Binary `0`: **1200 Hz**.
- Binary `1`: **2200 Hz**.
- Initial symbol duration: **about 60 ms**.
- Start with short messages and a quiet room.

The team must test and tune the frequencies, symbol duration, analyser configuration, and playback volume on the actual sender and receiver devices. If decoding is unreliable, increase symbol duration and reduce the message length before attempting a more complicated modulation scheme.

### Initial protocol definition

Agree on this message-frame structure before separate modules are implemented:

1. **Preamble:** repeated alternating bits so the receiver can detect an incoming signal and estimate timing.
2. **Synchronization marker:** a fixed bit pattern that identifies the exact beginning of the frame.
3. **Protocol version:** identifies the frame format.
4. **Payload length:** indicates how many payload bytes follow.
5. **Payload:** the message encoded as UTF-8 bytes.
6. **CRC-16:** checksum calculated over the agreed header fields and payload.

Protocol rules that the team must document and follow consistently:

- Transmit bits in one agreed order (use most-significant-bit first unless the team documents a different choice).
- Use the same byte order for all multi-byte header fields.
- Use one defined CRC-16 variant and identical parameters on both sender and receiver. Do not let different contributors independently choose different CRC variants.
- The receiver must not display a frame as valid until its length and CRC checks pass.
- The first release is **one-way**. Acknowledgment and retransmission are later enhancements because they require the devices to switch transmit/receive roles reliably.

---

## 5. Architecture and Folder Responsibilities

Keep the project modular. The folders below already match the agreed initial repository layout; add files within them as the implementation grows.

| Folder | Owner | What belongs there |
|---|---|---|
| `.kiro/` | Technical lead; everyone follows its guidance | Kiro specifications, steering instructions, and useful hooks |
| `src/components/` | Frontend owner | Sender/receiver screens, buttons, status indicators, message views, and reusable UI components |
| `src/audio/` | Audio owner | Audio context lifecycle, tone generation, microphone capture, frequency analysis, and signal detection |
| `src/protocol/` | Protocol owner | UTF-8 conversion, frame format, preamble, synchronization, length parsing, CRC, and frame validation |
| `src/integration/` | Technical lead with all owners | Connects the interface, audio engine, and protocol; coordinates transfer state and errors |
| `docs/` | Documentation/demo owner, reviewed by the team | Setup instructions, test results, architecture notes, and demo plan |

The repository root will also contain the normal application files, README, license, package metadata, and deployment configuration created during setup.

### Module boundaries

Agree on the following responsibilities before coding:

- **UI layer:** collects user actions and displays status/results. It must not implement signal processing or CRC logic.
- **Protocol layer:** converts text to frames and validates received frames. It must not access the microphone or speaker.
- **Audio layer:** transmits a supplied bit/frame sequence and reports detected bits or signal events. It must not decide whether a message is valid text.
- **Integration layer:** coordinates the modules, manages the overall send/receive state, and passes data between them.

This separation allows the UI and protocol work to proceed while the audio experiment is being built.

---

## 6. Team Responsibilities

### Official team-size constraint

The Kiroween 2026 rules state that a team may have **a maximum of three participants**. The project team has discussed four people working together, but only three are registered.

Do not list the fourth person as an official team member or imply that the team has four registered participants. Also do not assume that leaving someone off the registration automatically makes all substantive project work permissible. The rules contain a provision about contracting third-party technical assistance subject to ownership conditions, but the team's exact situation should be clarified with the hackathon organizer before assigning the fourth person project work or submission credit.

Until that clarification is received, the three registered participants are the owners of the official project tasks below. A fourth person's proposed contribution must remain subject to the organizer's written clarification and the official rules.

### Registered Member 1 — Technical Lead / Audio Engine

**Primary responsibility:** Make real data travel through sound.

Tasks, in order:

1. Confirm the frame and FSK decisions with the protocol owner before implementation begins.
2. Create a minimal audio transmission experiment that can play a known sequence of tones.
3. Build the sender audio module that converts bits into the agreed FSK tones.
4. Build the receiver capture and frequency-detection module.
5. Test the sender and receiver on two separate physical devices.
6. Tune symbol duration, frequencies, analyser settings, and playback level based on test results.
7. Integrate the audio modules with the protocol and UI through the agreed boundaries.
8. Own the final technical explanation of how acoustic transfer works.

**Definition of done:** A short known message can be sent from one physical device's speaker and recovered by a second device's microphone without using a network for the message itself.

### Registered Member 2 — Frontend / User Experience

**Primary responsibility:** Make the product understandable and usable.

Tasks, in order:

1. Agree on the screen flow with the technical lead.
2. Build the main application layout and clear Send / Receive navigation.
3. Build the sender screen with message input, character limit, and Send action.
4. Build the receiver screen with Start Listening and Stop Listening actions.
5. Build clear transfer states: ready, listening, transmitting, success, invalid frame, and failure.
6. Use temporary/mock status values while the audio modules are still being built; replace them with real events during integration.
7. Make the layout responsive for laptop and phone screens.
8. Connect the UI to the integration layer and test the complete user journey.

**Definition of done:** A first-time user can understand how to send or receive a message without verbal instructions from the developer.

### Registered Member 3 — Protocol / Integrity / Protocol Tests

**Primary responsibility:** Define the data format and make sure corrupted data is rejected.

Tasks, in order:

1. Write the exact frame specification with the technical lead: preamble, sync marker, version, length, payload, bit order, byte order, and CRC variant.
2. Implement text-to-UTF-8 and UTF-8-to-text handling.
3. Implement frame creation and frame parsing independently of audio hardware.
4. Implement CRC calculation and validation using one fixed CRC-16 variant.
5. Add tests for a normal message, empty input, allowed maximum length, Unicode text, damaged data, incomplete frames, and incorrect lengths.
6. Provide the agreed frame format and test examples to the audio owner.
7. Help integrate the decoder output with the protocol parser.
8. Maintain a concise protocol note in `docs/` so every contributor and AI assistant follows the same rules.

**Definition of done:** Given a bit sequence produced from a valid frame, the protocol module recovers the exact message; modified or incomplete frames are rejected.

### Proposed Fourth Helper — Only if the organizer confirms the arrangement is permitted

This is a proposed support role, **not an additional registered team position**. Do not rely on this role until the organizer clarifies whether the intended contribution is allowed under the rules.

Potential tasks if permitted:

1. Run the agreed manual test checklist on available devices and record results.
2. Report reproducible bugs with device, browser, distance, volume, and steps.
3. Check the app on narrow mobile and desktop screens.
4. Prepare README screenshots, concise setup instructions, and the demo shot list.
5. Help record and edit the final demonstration video.
6. Check that the repository and Devpost submission contain all required public links and instructions.

If the organizer does not permit the intended fourth-person involvement, reassign these support tasks among the three registered members. Do not conceal a contributor's role or make inaccurate authorship claims.

---

## 7. Task Dependencies and Working Method

### Work that can happen in parallel

- The frontend owner can build the interface using mock states while the audio and protocol modules are being implemented.
- The protocol owner can build and test frame creation/parsing without waiting for real audio.
- The audio owner can first transmit and detect a known test bit pattern before the full UI exists.

### Work that must happen in order

1. **Agree on protocol settings.** The sender and receiver must use the same frequencies, symbol duration, bit order, frame structure, and CRC settings.
2. **Prove the audio channel.** Transmit a known pattern and detect it on another device.
3. **Prove protocol round-trip.** Encode and decode a message in tests without audio.
4. **Connect protocol and audio.** Real bits must travel through sound and become a valid frame.
5. **Connect the UI.** The interface must use real transfer events, not permanent mock values.
6. **Add reliability enhancements.** Only after the first end-to-end transfer succeeds.
7. **Deploy and test over HTTPS.** Verify microphone access on the actual phone and laptop.
8. **Freeze features and prepare submission.** Reserve meaningful time for video and Devpost.

### Team communication rules

- Every task must have one directly responsible owner.
- Keep tasks small enough to finish and test within a few hours.
- Share the protocol specification before implementing modules that depend on it.
- Integrate working changes frequently; do not wait until the end to combine everyone's work.
- Use feature branches and pull requests. Keep `main` in a working state.
- Before changing a shared module or interface, tell the other owners.
- Do not silently change frequency values, bit order, CRC settings, or frame layout.
- Keep a short record of what works, what fails, and what remains.
- If using an AI coding assistant, give it this guide and the relevant task, not an instruction to rewrite the whole project.

---

## 8. Time-Critical Execution Plan

The official deadline is **Friday, December 4, 2026 at 2:00 PM Pacific Time**, which is **Saturday, December 5, 2026 at 3:00 AM Pakistan time**. No late submissions are accepted. At the time this guide was prepared (December 2, 2026, approximately 8:33 PM Pakistan time), the team had about 30.5 hours remaining. Re-check the time immediately before planning; do not treat this estimate as a live countdown.

The plan below assumes approximately 30 hours remain. The roles work in parallel wherever dependencies allow.

| Time budget | Main objective | Required result |
|---|---|---|
| First 1 hour | Lock scope, protocol contract, role ownership, and Kiro spec | One agreed design; no competing protocol versions |
| Hours 1–4 | Audio proof of concept | One device plays known FSK tones; another can distinguish the tones |
| Hours 1–5 (parallel) | UI shell and protocol module | Sender/receiver screens and independently tested frame encode/decode |
| Hours 4–9 | First real text transfer | Short text travels through speaker and microphone and is reconstructed |
| Hours 9–14 | Integration and CRC validation | Real UI, real audio, frame parsing, and corruption rejection work together |
| Hours 14–19 | Stabilization and device testing | Repeatable transfer on the actual demo devices; known limitations recorded |
| Hours 19–22 | HTTPS deployment | Public working app URL and successful microphone permission on mobile |
| Hours 22–25 | Visual polish and documentation | Clear UI, README, setup steps, testing instructions, and Kiro usage notes |
| Hours 25–28 | Demo recording and Devpost preparation | Public YouTube video under three minutes; submission content drafted |
| Final 2 hours | Freeze and submit | No risky features; final clean test, links checked, submission completed with buffer |

### Feature freeze

Stop adding features at least **six hours before the deadline**. Use the remaining time for reliability, deployment, video, and submission. If the demo still fails, remove optional features and focus on one reliable text transfer.

### Fallback decisions if implementation falls behind

If audio decoding is unreliable:

1. Reduce the maximum message length.
2. Increase symbol duration to give the receiver more time to identify each tone.
3. Increase the separation between the two test frequencies if device testing shows that the current pair is unreliable.
4. Improve the preamble and synchronization before adding new features.
5. Test at shorter distances in a quiet room and keep speaker volume consistent.
6. Keep the first version one-way; remove ACK/retransmission from the scope.

If the interface is behind:

1. Keep one simple Send screen and one simple Receive screen.
2. Prioritize clear status, message input, decoded result, and error state.
3. Remove decorative animation and secondary settings.

If time is critically short, do not fake a successful transfer or show a simulated result as real acoustic communication. Submit only what the application genuinely does, describe limitations honestly, and make the demo show the working path.

---

## 9. Testing Checklist

### Protocol tests — without speakers or microphones

- A normal short text message is encoded and recovered exactly.
- Unicode text is handled correctly.
- Empty messages are rejected or handled according to the agreed rule.
- The maximum supported payload length is enforced.
- An incorrect payload length is rejected.
- A modified payload fails CRC validation.
- An incomplete frame is not displayed as a valid message.
- Sender and receiver use the same bit order, byte order, and CRC parameters.

### Audio tests — two physical devices

- The sender emits clearly distinguishable zero and one tones.
- The receiver detects both tones from another device's speaker.
- A known bit pattern is recovered in the correct order.
- A short text message is recovered without corruption.
- The app works at the chosen demonstration distance.
- The test is repeated several times, not just once.
- The team records the device models, browsers, volume, distance, and room conditions.
- Background speech, music, and ordinary room noise are tested briefly so the team knows the limits.

### Full product tests

- Send mode and Receive mode are easy to find.
- Microphone permission is requested only after the user's action.
- Permission denied, missing microphone, and device errors produce understandable messages.
- The user can stop listening.
- A failed or corrupted frame is not shown as a successful received message.
- The deployed HTTPS app works on both demo devices.
- The demo path can be repeated without restarting the application unexpectedly.

### Demo reliability target

Before recording, complete at least five consecutive successful short-message transfers on the exact devices and in the same room/environment planned for the demo. If five consecutive successes are not achievable, reduce the demo message length, reduce the distance, or simplify the protocol until the demonstrated path is stable.

---

## 10. Security, Privacy, and Honest Product Claims

- Microphone access must be initiated by a clear user action.
- Show when the microphone is active and provide a way to stop it.
- Process received audio locally in the browser for the MVP; do not upload microphone audio to a server.
- Do not save recordings unless the user explicitly chooses a future feature that requires it.
- Do not claim encryption. CRC detects accidental corruption; it does not provide confidentiality or authentication.
- Do not claim that acoustic transfer is impossible to intercept. Anyone nearby with a microphone may be able to record the sound.
- Do not call this a secure air-gapped transfer system. It is a local acoustic transfer demonstration.
- Explain that the web page may be loaded over the internet, while the message transfer itself is acoustic and does not depend on an internet or wireless data connection.

---

## 11. Kiro Usage Plan

Kiroween requires a working application built using Kiro. Merely creating an empty `.kiro` folder is not enough to demonstrate meaningful use.

Use Kiro deliberately throughout development:

1. Create a concise project specification describing the product, constraints, and acceptance criteria.
2. Create a design/architecture specification covering the UI, audio engine, protocol, and integration boundaries.
3. Create ordered implementation tasks and give each task to its owner.
4. Add steering guidance so Kiro understands the fixed stack, folder responsibilities, limited deadline, and out-of-scope features.
5. Use Kiro to implement bounded tasks and review its changes rather than accepting broad rewrites.
6. Ask Kiro to help generate or review protocol test cases and edge cases.
7. Use hooks only where they provide a real benefit, such as running a build or focused tests after relevant changes. Do not add unused hooks just to make the folder look populated.
8. Keep evidence of how Kiro helped: specs created, workflows used, meaningful implementation tasks, reviews, and problems it helped resolve.

### Suggested `.kiro` organization

- **Specs:** product requirements, architecture/design, and implementation task plan.
- **Steering:** product constraints, technical stack, coding conventions, module boundaries, and scope restrictions.
- **Hooks:** only useful, tested workflow automation.

Never add `.kiro/` or its contents to `.gitignore`. Kiroween requires the `.kiro` directory at the root of the public GitHub repository as evidence of Kiro usage.

### Instructions for any AI assistant reading this guide

Treat this document as the project-level source of truth. Before proposing or changing implementation:

- Read the whole guide and inspect the current repository state.
- Identify the specific task and its owner.
- Preserve the agreed React + TypeScript + Vite architecture unless the technical lead approves a change.
- Do not add a backend, database, AI model, file transfer, or unrelated feature without approval.
- Do not silently change the FSK frequencies, symbol timing, frame layout, bit order, or CRC configuration.
- Do not create fake transfer states or mock a successful acoustic transfer in the final product.
- Make focused changes only in the relevant module.
- Explain any new dependency and why it is necessary before adding it.
- Run the relevant tests/build after changes and report what passed and what failed.
- If a requirement is unclear or conflicts with this guide, ask the technical lead before making an architectural change.

---

## 12. GitHub and Repository Requirements

The repository must remain public for judging and contain everything needed to inspect, install, and run the project.

Required repository items:

- All application source code and assets.
- `README.md` with project purpose, requirements, setup, run instructions, device instructions, limitations, and screenshots.
- An open-source license file at the repository root. Choose a license the registered team is comfortable using; MIT is a simple option if it fits the team's intentions and all included dependencies/assets are compatible.
- The root `.kiro/` directory, containing the actual specs/steering/hooks used by the team.
- Clear instructions for granting microphone access and testing between two devices.
- A public deployment URL or other working test access for judges.

Do not commit secrets, personal access tokens, API keys, private credentials, or local environment files.

### Git working rules

- Keep the default branch deployable.
- Use one feature branch per task or feature.
- Commit small, meaningful changes.
- Merge through pull requests or team review.
- Pull the latest changes before starting work.
- Do not overwrite another person's unfinished changes.
- Never delete `.kiro/` during cleanup.

---

## 13. Kiroween Submission Checklist

Check the official rules again before submitting. The following requirements were verified against the Kiroween 2026 pages when this guide was prepared.

- [ ] Submit under the **Frankenstein** category.
- [ ] Ensure the official team contains no more than three participants.
- [ ] Confirm the role and permissibility of any additional helper with the organizer; do not misrepresent team membership or authorship.
- [ ] Working application URL is included.
- [ ] Public GitHub repository URL is included.
- [ ] Repository contains all source code, assets, and functional instructions.
- [ ] Repository is public and includes a visible open-source license.
- [ ] Root `.kiro/` directory is present and not ignored by Git.
- [ ] Project description explains the problem, the acoustic communication concept, the features, and how to use the app.
- [ ] Public YouTube demo is **under three minutes** and shows the real application working on its intended devices.
- [ ] Video uses no unlicensed copyrighted music, third-party trademarks, or other copyrighted material without permission.
- [ ] Submission includes an accurate write-up of how Kiro was used.
- [ ] Judges can access and test the project without payment or unnecessary restrictions.
- [ ] Final submission is completed before **December 5, 2026, 3:00 AM Pakistan time**.

### Suggested demonstration structure (under 3 minutes)

1. **Opening (10–15 seconds):** State the concept: short messages transferred through sound, not a wireless data connection.
2. **Show both devices (10–15 seconds):** One is in Send mode; the other is in Receive mode.
3. **Demonstrate the transfer (30–60 seconds):** Start listening, send a short message, show the tone transmission, and show the exact received message with a valid CRC result.
4. **Explain the technology (20–30 seconds):** Briefly explain FSK, speaker-to-microphone transfer, framing, and integrity checking.
5. **Show the product (15–25 seconds):** Show the interface, error handling, and the practical use case.
6. **Kiro development explanation (20–30 seconds):** Explain the specs, steering, and Kiro-assisted workflows that were genuinely used.

The demo must show real working behaviour. If the team demonstrates transfer with Wi-Fi/Bluetooth disabled, first load the web app on both devices and test that exact demonstration procedure beforehand. Do not claim the entire web app works offline unless offline support has actually been implemented and tested.

---

## 14. Current Decisions and Open Items

### Decisions already agreed

- Project name: **SONICDROP**.
- Category: **Frankenstein**.
- Product form: browser-based application.
- Initial stack: React, TypeScript, Vite, Tailwind CSS, and browser-native audio APIs.
- Core transfer method: acoustic FSK.
- Initial demonstration: short text message from one device's speaker to another device's microphone.
- Initial transfer direction: one-way; ACK/retransmission are optional later work.
- No backend for the MVP.
- Use GitHub as the source of truth for code and this guide.

### Decisions the team must finalize immediately

- [ ] Names and GitHub accounts of the three registered participants.
- [ ] Written clarification from the organizer about the proposed fourth person's intended contribution.
- [ ] Exact CRC-16 variant and parameters.
- [ ] Exact preamble and synchronization marker.
- [ ] Confirmed bit order and byte order.
- [ ] Final FSK frequencies and symbol duration after physical-device testing.
- [ ] Maximum MVP message length.
- [ ] Hosting provider for the HTTPS demo.
- [ ] Final demo devices and browsers.

### Definition of project success

SONICDROP is ready to submit when a judge can open the deployed app on two ordinary devices, grant microphone permission on the receiver, send a short message from the sender's speaker, see the receiver recover the exact message, and see the integrity check pass. The public repository, Kiro evidence, documentation, and short demonstration video must also be ready.

---

## 15. Reference Links

### Kiroween

- [Kiroween 2026 — Official Rules](https://kiroween.devpost.com/rules)
- [Kiroween 2026 — Hackathon Page and Submission Requirements](https://kiroween.devpost.com/)

### Development technologies

- [React Documentation](https://react.dev/learn)
- [Vite Guide](https://vite.dev/guide/)
- [Tailwind CSS Documentation](https://tailwindcss.com/docs)
- [MDN — Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)
- [MDN — AnalyserNode frequency data](https://developer.mozilla.org/en-US/docs/Web/API/AnalyserNode/getByteFrequencyData)
- [MDN — MediaDevices.getUserMedia](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- [Vitest Documentation](https://vitest.dev/guide/)

---

**End of guide.** Keep this file updated when the team makes a real architectural or scope decision. Do not rewrite it for every small implementation change; use GitHub Issues or the task board for day-to-day progress.
