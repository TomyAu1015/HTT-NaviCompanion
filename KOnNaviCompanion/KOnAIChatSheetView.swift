import SwiftUI
import UniformTypeIdentifiers
import Speech
import AVFoundation

private enum KOnAIChatTheme {
    static let httCrimson = Color(red: 0.78, green: 0.18, blue: 0.22)
    static let httGold = Color(red: 0.88, green: 0.72, blue: 0.38)
    static let httCream = Color(red: 0.99, green: 0.96, blue: 0.90)
    static let darkBg = Color(red: 0.08, green: 0.09, blue: 0.13)
    static let cardBg = Color(red: 0.13, green: 0.15, blue: 0.20)
}

struct KOnAIChatSheetView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var musicManager = KOnMusicManager.shared
    @ObservedObject var llm = KOnLocalLLMManager.shared
    @StateObject private var voiceInput = KOnVoiceInputManager()
    @Environment(\.dismiss) private var dismiss

    var onOpenGameRoom: () -> Void

    @State private var selectedTab: Int = 0
    @State private var inputText: String = ""
    @State private var showFileImporter: Bool = false
    @State private var micPressStartDate: Date? = nil
    @State private var isVoiceCallMode: Bool = false
    @State private var voiceCallTranscript: String = ""
    @State private var voiceCallSilenceTask: DispatchWorkItem? = nil
    @State private var voiceCallSubmitted: Bool = false
    @State private var voiceCallPendingResume: Bool = false

    private func dismissKeyboard() {
        UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
    }

    var body: some View {
        NavigationView {
            KOnAIChatMainContentView(
                manager: manager,
                llm: llm,
                voiceInput: voiceInput,
                selectedTab: $selectedTab,
                inputText: $inputText,
                showFileImporter: $showFileImporter,
                micPressStartDate: $micPressStartDate,
                isVoiceCallMode: isVoiceCallMode,
                voiceCallTranscript: voiceCallTranscript,
                voiceCallSubmitted: voiceCallSubmitted,
                dismissKeyboard: dismissKeyboard,
                onDismissSheet: { dismiss() },
                onToggleVoiceCall: {
                    if isVoiceCallMode { endVoiceCallMode() } else { startVoiceCallMode() }
                },
                onBeginVoiceCallTurn: { beginVoiceCallListeningTurn() },
                onSubmitVoiceCall: { submitVoiceCallTranscript() },
                onEndVoiceCall: { endVoiceCallMode() },
                onScheduleVoiceCallNextTurn: { scheduleVoiceCallNextTurn() }
            )
            .navigationTitle("放课后茶会 · AI 副驾")
            .navigationBarTitleDisplayMode(.inline)
            .preferredColorScheme(.dark)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("收起键盘") { dismissKeyboard() }
                        .foregroundColor(KOnAIChatTheme.httGold)
                }
                ToolbarItem(placement: .navigationBarLeading) {
                    Button(action: { llm.enableVoiceBroadcast.toggle() }) {
                        Image(systemName: llm.enableVoiceBroadcast ? "speaker.wave.2.fill" : "speaker.slash.fill")
                            .foregroundColor(llm.enableVoiceBroadcast ? KOnAIChatTheme.httGold : .gray)
                    }
                }
                ToolbarItem(placement: .navigationBarTrailing) {
                    Button("完成") { dismiss() }
                        .foregroundColor(KOnAIChatTheme.httGold)
                        .font(.system(size: 15, weight: .bold))
                }
            }
        }
        .onAppear {
            llm.onRequestOpenGameRoom = {
                dismiss()
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    onOpenGameRoom()
                }
            }
            llm.cancelIdleUnload()
            llm.checkPreviousCrashGuard()
            llm.autoMountIfNeeded()
        }
        .onDisappear {
            llm.scheduleIdleUnloadIfNeeded()
        }
        .fileImporter(
            isPresented: $showFileImporter,
            allowedContentTypes: [UTType.data, UTType.item],
            allowsMultipleSelection: false
        ) { result in
            if case .success(let urls) = result, let first = urls.first {
                llm.importLocalGGUF(from: first)
            }
        }
    }

    private func startVoiceCallMode() {
        dismissKeyboard()
        llm.enableVoiceBroadcast = true
        isVoiceCallMode = true
        beginVoiceCallListeningTurn()
    }

    private func endVoiceCallMode() {
        isVoiceCallMode = false
        voiceCallPendingResume = false
        voiceCallSilenceTask?.cancel()
        voiceCallSilenceTask = nil
        voiceInput.stopRecording()
        llm.stopAllSpeech()
    }

    private func beginVoiceCallListeningTurn() {
        guard isVoiceCallMode else { return }
        voiceCallPendingResume = false
        voiceCallSilenceTask?.cancel()
        voiceCallTranscript = ""
        voiceCallSubmitted = false

        voiceInput.startRecording { partial in
            guard isVoiceCallMode && !voiceCallSubmitted else { return }
            let trimmed = partial.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return }
            if trimmed == voiceCallTranscript && voiceCallSilenceTask != nil { return }
            voiceCallTranscript = trimmed
            voiceCallSilenceTask?.cancel()
            let task = DispatchWorkItem {
                submitVoiceCallTranscript()
            }
            voiceCallSilenceTask = task
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.4, execute: task)
        }
    }

    private func submitVoiceCallTranscript() {
        guard isVoiceCallMode, !voiceCallSubmitted else { return }
        let q = voiceCallTranscript.trimmingCharacters(in: .whitespacesAndNewlines)
        voiceCallSilenceTask?.cancel()
        voiceCallSilenceTask = nil
        voiceInput.stopRecording()
        guard !q.isEmpty else {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                if isVoiceCallMode && !llm.isGenerating && !llm.isTtsSpeaking {
                    beginVoiceCallListeningTurn()
                }
            }
            return
        }
        voiceCallSubmitted = true
        llm.sendUserMessage(q)
    }

    private func scheduleVoiceCallNextTurn() {
        guard isVoiceCallMode, !voiceCallPendingResume else { return }
        voiceCallPendingResume = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) {
            guard isVoiceCallMode, !llm.isGenerating, !llm.isTtsSpeaking, !voiceInput.isRecording else {
                voiceCallPendingResume = false
                return
            }
            beginVoiceCallListeningTurn()
        }
    }
}

private struct KOnAIChatMainContentView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    @Binding var selectedTab: Int
    @Binding var inputText: String
    @Binding var showFileImporter: Bool
    @Binding var micPressStartDate: Date?
    let isVoiceCallMode: Bool
    let voiceCallTranscript: String
    let voiceCallSubmitted: Bool
    let dismissKeyboard: () -> Void
    let onDismissSheet: () -> Void
    let onToggleVoiceCall: () -> Void
    let onBeginVoiceCallTurn: () -> Void
    let onSubmitVoiceCall: () -> Void
    let onEndVoiceCall: () -> Void
    let onScheduleVoiceCallNextTurn: () -> Void

    var body: some View {
        ZStack {
            KOnAIChatTheme.darkBg.ignoresSafeArea()
            VStack(spacing: 8) {
                KOnAIChatTopTabBarView(
                    selectedTab: $selectedTab,
                    isVoiceCallMode: isVoiceCallMode,
                    dismissKeyboard: dismissKeyboard,
                    onToggleVoiceCall: onToggleVoiceCall
                )
                if isVoiceCallMode {
                    KOnAIChatVoiceCallView(
                        manager: manager,
                        llm: llm,
                        voiceInput: voiceInput,
                        voiceCallTranscript: voiceCallTranscript,
                        voiceCallSubmitted: voiceCallSubmitted,
                        onBeginTurn: onBeginVoiceCallTurn,
                        onSubmit: onSubmitVoiceCall,
                        onEndCall: onEndVoiceCall,
                        onDismissSheet: onDismissSheet
                    )
                } else if selectedTab == 0 {
                    KOnAIChatConversationTabView(
                        manager: manager,
                        llm: llm,
                        voiceInput: voiceInput,
                        selectedTab: $selectedTab,
                        inputText: $inputText,
                        micPressStartDate: $micPressStartDate,
                        dismissKeyboard: dismissKeyboard,
                        onDismissSheet: onDismissSheet
                    )
                } else {
                    KOnAIModelManagerTabView(
                        llm: llm,
                        voiceInput: voiceInput,
                        showFileImporter: $showFileImporter,
                        dismissKeyboard: dismissKeyboard
                    )
                }
            }
        }
        .onChange(of: llm.isGenerating) { gen in
            if isVoiceCallMode && !gen && !llm.isTtsSpeaking {
                onScheduleVoiceCallNextTurn()
            }
        }
        .onChange(of: voiceInput.isRecording) { rec in
            if isVoiceCallMode && !rec && !voiceCallSubmitted && !llm.isGenerating && !llm.isTtsSpeaking {
                let pending = voiceCallTranscript.trimmingCharacters(in: .whitespacesAndNewlines)
                if !pending.isEmpty { onSubmitVoiceCall() } else { onScheduleVoiceCallNextTurn() }
            }
        }
        .onChange(of: llm.isTtsSpeaking) { speaking in
            if isVoiceCallMode && !speaking && !llm.isGenerating {
                onScheduleVoiceCallNextTurn()
            }
        }
        .onDisappear {
            if isVoiceCallMode || voiceInput.isRecording {
                onEndVoiceCall()
            }
        }
    }
}

private struct KOnAIChatTopTabBarView: View {
    @Binding var selectedTab: Int
    let isVoiceCallMode: Bool
    let dismissKeyboard: () -> Void
    let onToggleVoiceCall: () -> Void

    var body: some View {
        HStack(spacing: 6) {
            KOnAIChatTabButtonView(title: "🍵 茶会对话", isSelected: selectedTab == 0) {
                dismissKeyboard(); selectedTab = 0
            }
            KOnAIChatTabButtonView(title: "⚙️ 模型与记忆", isSelected: selectedTab == 1) {
                dismissKeyboard(); selectedTab = 1
            }
            Button(action: onToggleVoiceCall) {
                HStack(spacing: 4) {
                    Image(systemName: isVoiceCallMode ? "phone.down.fill" : "phone.fill")
                        .font(.system(size: 11, weight: .bold))
                    Text(isVoiceCallMode ? "挂断" : "语音对讲")
                        .font(.system(size: 11.5, weight: .black))
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .background(isVoiceCallMode ? Color.red : Color(red: 0.14, green: 0.56, blue: 0.34))
                .foregroundColor(.white)
                .cornerRadius(10)
            }
        }
        .padding(.horizontal, 12)
        .padding(.top, 6)
    }
}

private struct KOnAIChatTabButtonView: View {
    let title: String
    let isSelected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 13, weight: .bold))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .background(isSelected ? KOnAIChatTheme.httCrimson : KOnAIChatTheme.cardBg)
                .foregroundColor(isSelected ? .white : KOnAIChatTheme.httCream.opacity(0.8))
                .cornerRadius(10)
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(isSelected ? KOnAIChatTheme.httGold : Color.white.opacity(0.12), lineWidth: 1))
        }
    }
}

// MARK: - Tab 0: K-ON! Co-Pilot Chat
private struct KOnAIChatConversationTabView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    @Binding var selectedTab: Int
    @Binding var inputText: String
    @Binding var micPressStartDate: Date?
    let dismissKeyboard: () -> Void
    let onDismissSheet: () -> Void
    @FocusState private var isInputFocused: Bool

    private func hideKeyboard() {
        isInputFocused = false
        dismissKeyboard()
    }

    var body: some View {
        VStack(spacing: 8) {
            KOnAIChatContextBarView(manager: manager, llm: llm, selectedTab: $selectedTab)
            KOnAIChatQuickChipsBarView(llm: llm, dismissKeyboard: hideKeyboard)
            KOnAIChatMessageScrollView(
                llm: llm,
                dismissKeyboard: hideKeyboard,
                onDismissSheet: onDismissSheet
            )
            KOnAIChatVoiceStatusBannerView(voiceInput: voiceInput)
            KOnAIChatInputBarView(
                llm: llm,
                voiceInput: voiceInput,
                inputText: $inputText,
                micPressStartDate: $micPressStartDate,
                isInputFocused: $isInputFocused,
                dismissKeyboard: hideKeyboard
            )
        }
    }
}

private struct KOnAIChatContextBarView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var llm: KOnLocalLLMManager
    @Binding var selectedTab: Int

    var body: some View {
        HStack(spacing: 8) {
            Button(action: {
                if llm.hasSavedCloudKey { llm.toggleCloudLocalMode() } else { selectedTab = 1 }
            }) {
                Text("[\(manager.selectedCharacter.displayName(.zhHans)) · \(llm.isCloudActive ? "☁️ " + llm.cloudProvider.label : "📱 本地")]")
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
                    .padding(.horizontal, 6).padding(.vertical, 2)
                    .background(Color.white.opacity(0.08))
                    .cornerRadius(6)
            }
            Spacer()
            Text("\(Int(manager.currentSpeedKmh)) km/h")
                .font(.system(size: 11, weight: .bold, design: .monospaced))
                .foregroundColor(.green)
            Button(action: { llm.enableWebSearch.toggle() }) {
                Text(llm.enableWebSearch ? "🌐联网:开" : "🌐联网:关")
                    .font(.system(size: 10, weight: .bold))
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(llm.enableWebSearch ? Color.blue.opacity(0.45) : Color.white.opacity(0.12))
                    .foregroundColor(KOnAIChatTheme.httCream)
                    .cornerRadius(6)
            }
            Button(action: {
                llm.ttsAccent = (llm.ttsAccent == .mandarin) ? .cantonese : .mandarin
            }) {
                Text("播报:\(llm.ttsAccent.label)")
                    .font(.system(size: 10, weight: .bold))
                    .padding(.horizontal, 7).padding(.vertical, 3)
                    .background(Color.white.opacity(0.12))
                    .foregroundColor(KOnAIChatTheme.httCream)
                    .cornerRadius(6)
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(10)
        .padding(.horizontal, 12)
    }
}

private struct KOnAIChatQuickChipsBarView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let dismissKeyboard: () -> Void

    private let chips: [(String, String)] = [
        ("🚗 路况汇报", "汇报一下当前路况和还有多久到"),
        ("🍵 茶会复盘", "茶会复盘！吐槽一下刚才的牌局"),
        ("🎸 切一首轻音", "切歌，放下一首轻音歌"),
        ("☕ 找附近咖啡馆", "帮我找一下附近的咖啡馆"),
        ("🀄 开棋牌室", "我想打拉密牌，打开棋牌室")
    ]

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(chips, id: \.0) { item in
                    Button(action: { dismissKeyboard(); llm.sendUserMessage(item.1) }) {
                        Text(item.0)
                            .font(.system(size: 11, weight: .bold))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 6)
                            .background(KOnAIChatTheme.cardBg)
                            .foregroundColor(KOnAIChatTheme.httCream)
                            .cornerRadius(14)
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(KOnAIChatTheme.httGold.opacity(0.4), lineWidth: 1))
                    }
                    .disabled(llm.isGenerating)
                }
            }
            .padding(.horizontal, 12)
        }
    }
}

private struct KOnAIChatMessageScrollView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let dismissKeyboard: () -> Void
    let onDismissSheet: () -> Void

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 10) {
                    ForEach(llm.messages) { msg in
                        KOnAIChatMessageBubbleView(
                            llm: llm,
                            msg: msg,
                            onDismissSheet: onDismissSheet
                        )
                        .id(msg.id)
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .simultaneousGesture(DragGesture(minimumDistance: 16).onChanged { _ in dismissKeyboard() })
            .onChange(of: llm.messages.count) { _ in
                if let last = llm.messages.last {
                    withAnimation { proxy.scrollTo(last.id, anchor: .bottom) }
                }
            }
        }
    }
}

private struct KOnAIChatVoiceStatusBannerView: View {
    @ObservedObject var voiceInput: KOnVoiceInputManager
    private static let barMultipliers: [CGFloat] = [0.45, 0.85, 1.0, 0.7, 0.5]

    var body: some View {
        if voiceInput.isRecording || !voiceInput.statusMessage.isEmpty {
            HStack(spacing: 6) {
                if voiceInput.isRecording {
                    HStack(spacing: 2) {
                        ForEach(Self.barMultipliers, id: \.self) { mult in
                            RoundedRectangle(cornerRadius: 2)
                                .fill(KOnAIChatTheme.httGold)
                                .frame(width: 3, height: 6.0 + 14.0 * voiceInput.rmsLevel * mult)
                        }
                    }
                } else {
                    Circle()
                        .fill(KOnAIChatTheme.httGold)
                        .frame(width: 7, height: 7)
                }
                Text(voiceInput.isRecording
                     ? "🎙️ 正在聆听（\(voiceInput.selectedLanguage.shortLabel) · 软件内直录）..."
                     : voiceInput.statusMessage)
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundColor(voiceInput.isRecording ? Color(red: 1.0, green: 0.72, blue: 0.72) : KOnAIChatTheme.httCream)
                    .lineLimit(2)
                Spacer()
                if voiceInput.isRecording {
                    Button("完成") { voiceInput.stopRecording() }
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(KOnAIChatTheme.httGold)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 5)
            .background(Color.white.opacity(0.08))
            .cornerRadius(10)
            .padding(.horizontal, 12)
        }
    }
}

private struct KOnAIChatInputBarView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    @Binding var inputText: String
    @Binding var micPressStartDate: Date?
    var isInputFocused: FocusState<Bool>.Binding
    let dismissKeyboard: () -> Void

    private func sendCurrentText() {
        voiceInput.stopRecording()
        let q = inputText
        inputText = ""
        dismissKeyboard()
        llm.sendUserMessage(q)
    }

    var body: some View {
        HStack(spacing: 6) {
            Menu {
                ForEach(KOnVoiceInputLanguage.allCases) { lang in
                    Button(action: { voiceInput.setLanguage(lang) }) {
                        HStack {
                            Text(lang.displayName)
                            if voiceInput.selectedLanguage == lang { Image(systemName: "checkmark") }
                        }
                    }
                }
            } label: {
                Text(voiceInput.selectedLanguage.shortLabel)
                    .font(.system(size: 11, weight: .black))
                    .foregroundColor(KOnAIChatTheme.httGold)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 9)
                    .background(KOnAIChatTheme.cardBg)
                    .cornerRadius(14)
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))
            }

            Image(systemName: voiceInput.isRecording ? "stop.fill" : "mic.fill")
                .font(.system(size: 15, weight: .bold))
                .foregroundColor(.white)
                .frame(width: 36, height: 36)
                .background(voiceInput.isRecording ? Color.red : Color(red: 0.16, green: 0.48, blue: 0.88))
                .clipShape(Circle())
                .scaleEffect(voiceInput.isRecording ? 1.1 : 1.0)
                .animation(.easeInOut(duration: 0.15), value: voiceInput.isRecording)
                .gesture(
                    DragGesture(minimumDistance: 0)
                        .onChanged { _ in
                            if micPressStartDate == nil {
                                micPressStartDate = Date()
                                dismissKeyboard()
                                if !voiceInput.isRecording {
                                    let basePrefix = inputText.trimmingCharacters(in: .whitespacesAndNewlines)
                                    voiceInput.startRecording { partial in
                                        inputText = basePrefix.isEmpty ? partial : (basePrefix + " " + partial)
                                    }
                                } else {
                                    voiceInput.stopRecording()
                                    micPressStartDate = Date.distantPast
                                }
                            }
                        }
                        .onEnded { _ in
                            let started = micPressStartDate ?? Date()
                            micPressStartDate = nil
                            if started != Date.distantPast && Date().timeIntervalSince(started) >= 0.35 && voiceInput.isRecording {
                                voiceInput.finishRecordingGracefully()
                            }
                        }
                )

            TextField("语音或打字提问，支持粤语/多语言...", text: $inputText)
                .focused(isInputFocused)
                .textFieldStyle(.plain)
                .submitLabel(.send)
                .onSubmit { sendCurrentText() }
                .font(.system(size: 14))
                .foregroundColor(.white)
                .padding(.horizontal, 10)
                .padding(.vertical, 9)
                .background(KOnAIChatTheme.cardBg)
                .cornerRadius(18)
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))

            Button(action: { sendCurrentText() }) {
                Image(systemName: llm.isGenerating ? "hourglass" : "paperplane.fill")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundColor(.white)
                    .frame(width: 36, height: 36)
                    .background(llm.isGenerating ? Color.gray : KOnAIChatTheme.httCrimson)
                    .clipShape(Circle())
            }
            .disabled(llm.isGenerating || inputText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .padding(.horizontal, 10)
        .padding(.bottom, 10)
    }
}

private struct KOnAIChatNearbyPlaceCardView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let idx: Int
    let place: KOnAINearbyPlace
    let onDismissSheet: () -> Void

    var body: some View {
        let distLabel = place.distanceMeters < 1000 ? "\(Int(place.distanceMeters))m" : String(format: "%.1fkm", place.distanceMeters / 1000.0)
        HStack(spacing: 8) {
            VStack(alignment: .leading, spacing: 2) {
                Text("\(idx + 1). \(place.name)")
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                Text("距你 \(distLabel)" + (place.address.isEmpty ? "" : " · \(place.address)"))
                    .font(.system(size: 10))
                    .foregroundColor(.gray)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            Button(action: {
                llm.navigateToNearbyPlace(place)
                onDismissSheet()
            }) {
                Text("一键导航")
                    .font(.system(size: 10, weight: .bold))
                    .padding(.horizontal, 9)
                    .padding(.vertical, 5)
                    .background(Color.blue)
                    .foregroundColor(.white)
                    .cornerRadius(7)
            }
            .buttonStyle(PlainButtonStyle())
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 7)
        .background(Color(red: 0.10, green: 0.13, blue: 0.20))
        .cornerRadius(10)
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))
    }
}

private struct KOnAIChatMessageBubbleView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let msg: KOnAIChatMessage
    let onDismissSheet: () -> Void

    var body: some View {
        HStack {
            if msg.isUser { Spacer(minLength: 42) }
            VStack(alignment: msg.isUser ? .trailing : .leading, spacing: 4) {
                if !msg.isUser {
                    HStack(spacing: 5) {
                        Text(msg.speakerName)
                            .font(.system(size: 11, weight: .bold))
                            .foregroundColor(KOnAIChatTheme.httGold)
                        if !msg.emotionTag.isEmpty {
                            Text("[\(msg.emotionTag)]")
                                .font(.system(size: 10, weight: .semibold))
                                .padding(.horizontal, 5).padding(.vertical, 1)
                                .background(KOnAIChatTheme.httCrimson.opacity(0.55))
                                .foregroundColor(.white)
                                .cornerRadius(4)
                        }
                    }
                }
                Text(msg.text.isEmpty ? "..." : msg.text)
                    .font(.system(size: 14))
                    .foregroundColor(msg.isUser ? .white : KOnAIChatTheme.httCream)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(msg.isUser ? KOnAIChatTheme.httCrimson : KOnAIChatTheme.cardBg)
                    .cornerRadius(14)
                if !msg.nearbyPlaces.isEmpty {
                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(msg.nearbyPlaces.enumerated()), id: \.element.id) { idx, place in
                            KOnAIChatNearbyPlaceCardView(llm: llm, idx: idx, place: place, onDismissSheet: onDismissSheet)
                        }
                    }
                    .frame(maxWidth: 290, alignment: .leading)
                    .padding(.top, 4)
                }
                if let hint = msg.actionHint {
                    Text("✨ \(hint)")
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(.green)
                }
            }
            if !msg.isUser { Spacer(minLength: 36) }
        }
    }
}

// MARK: - Doubao-Style Hands-Free Continuous Voice Call Mode
private struct KOnAIChatVoiceCallView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    let voiceCallTranscript: String
    let voiceCallSubmitted: Bool
    let onBeginTurn: () -> Void
    let onSubmit: () -> Void
    let onEndCall: () -> Void
    let onDismissSheet: () -> Void

    private var statusPromptText: String {
        if voiceInput.isRecording {
            return "🎙️ \(manager.selectedCharacter.displayName(.zhHans)) 正在听你说…（说完停顿自动发送，轻触头像可立刻发送）"
        }
        if llm.isGenerating {
            return "💭 \(manager.selectedCharacter.displayName(.zhHans)) 思考中…（轻触头像可打断）"
        }
        if llm.isTtsSpeaking {
            return "🔊 正在语音回复…（轻触头像可抢话打断）"
        }
        return "🎧 准备聆听下一句…"
    }

    var body: some View {
        VStack(spacing: 14) {
            Spacer(minLength: 8)
            KOnAIChatVoiceCallBadgeRowView(llm: llm, voiceInput: voiceInput, onRestartTurn: onBeginTurn)
            KOnAIChatVoiceCallOrbView(
                manager: manager,
                llm: llm,
                voiceInput: voiceInput,
                onTapOrb: {
                    if llm.isGenerating || llm.isTtsSpeaking {
                        llm.cancelCurrentGeneration()
                        onBeginTurn()
                    } else if voiceInput.isRecording && !voiceCallTranscript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        onSubmit()
                    } else if !voiceInput.isRecording && !llm.isGenerating {
                        onBeginTurn()
                    }
                }
            )
            Text(statusPromptText)
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(KOnAIChatTheme.httGold)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 16)
            KOnAIChatVoiceCallTranscriptAreaView(
                llm: llm,
                voiceInput: voiceInput,
                voiceCallTranscript: voiceCallTranscript,
                voiceCallSubmitted: voiceCallSubmitted,
                onSubmit: onSubmit,
                onEndCall: onEndCall,
                onDismissSheet: onDismissSheet
            )
            if !voiceInput.statusMessage.isEmpty {
                Text(voiceInput.statusMessage)
                    .font(.system(size: 11))
                    .foregroundColor(.orange)
                    .padding(.horizontal, 16)
            }
            Spacer(minLength: 8)
            KOnAIChatVoiceCallControlsRowView(
                onInterrupt: {
                    llm.cancelCurrentGeneration()
                    onBeginTurn()
                },
                onEndCall: onEndCall
            )
        }
    }
}

private struct KOnAIChatVoiceCallBadgeRowView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    let onRestartTurn: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Menu {
                ForEach(KOnVoiceInputLanguage.allCases) { lang in
                    Button(action: {
                        voiceInput.setLanguage(lang)
                        if voiceInput.isRecording { onRestartTurn() }
                    }) {
                        HStack {
                            Text(lang.displayName)
                            if voiceInput.selectedLanguage == lang { Image(systemName: "checkmark") }
                        }
                    }
                }
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "globe")
                    Text("语言：\(voiceInput.selectedLanguage.shortLabel)")
                }
                .font(.system(size: 12, weight: .bold))
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(KOnAIChatTheme.cardBg)
                .foregroundColor(KOnAIChatTheme.httGold)
                .cornerRadius(14)
                .overlay(RoundedRectangle(cornerRadius: 14).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))
            }

            Text(llm.cloudProvider != .local && !llm.cloudApiKey.isEmpty ? "☁️ \(llm.cloudProvider.label)" : "📱 本地 Qwen2.5")
                .font(.system(size: 11, weight: .bold))
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(Color.white.opacity(0.08))
                .foregroundColor(KOnAIChatTheme.httCream)
                .cornerRadius(14)
        }
    }
}

private struct KOnAIChatVoiceCallOrbView: View {
    @ObservedObject var manager: AudioPlayerManager
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    let onTapOrb: () -> Void

    var body: some View {
        ZStack {
            Circle()
                .fill(
                    RadialGradient(
                        gradient: Gradient(colors: [
                            (voiceInput.isRecording ? Color.cyan : (llm.isTtsSpeaking ? KOnAIChatTheme.httGold : KOnAIChatTheme.httCrimson)).opacity(0.38),
                            Color.clear
                        ]),
                        center: .center,
                        startRadius: 28,
                        endRadius: 96
                    )
                )
                .frame(width: 192, height: 192)
                .scaleEffect(voiceInput.isRecording ? (1.0 + voiceInput.rmsLevel * 0.22) : (llm.isTtsSpeaking ? 1.08 : 0.96))
                .animation(.easeInOut(duration: 0.25), value: voiceInput.rmsLevel)

            Circle()
                .stroke(
                    AngularGradient(
                        gradient: Gradient(colors: [KOnAIChatTheme.httGold, KOnAIChatTheme.httCrimson, Color.cyan, KOnAIChatTheme.httGold]),
                        center: .center
                    ),
                    lineWidth: 3.0
                )
                .frame(width: 140, height: 140)
                .shadow(color: (voiceInput.isRecording ? Color.cyan : KOnAIChatTheme.httGold).opacity(0.65), radius: 10)

            Circle()
                .fill(
                    LinearGradient(
                        gradient: Gradient(colors: [Color(red: 0.16, green: 0.12, blue: 0.22), Color(red: 0.08, green: 0.09, blue: 0.14)]),
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
                .frame(width: 130, height: 130)

            if let sprite = manager.currentSpriteFrame {
                Image(uiImage: sprite)
                    .interpolation(.none)
                    .resizable()
                    .scaledToFit()
                    .frame(width: 96, height: 96)
                    .scaleEffect(voiceInput.isRecording ? (1.0 + voiceInput.rmsLevel * 0.08) : 1.0)
                    .animation(.easeOut(duration: 0.12), value: voiceInput.rmsLevel)
            } else {
                Image(systemName: voiceInput.isRecording ? "waveform" : "sparkles")
                    .font(.system(size: 38, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
            }

            KOnAIChatVoiceEqualizerPillView(isRecording: voiceInput.isRecording, rmsLevel: voiceInput.rmsLevel, isTtsSpeaking: llm.isTtsSpeaking)
                .offset(y: 66)
        }
        .padding(.bottom, 10)
        .onTapGesture(perform: onTapOrb)
    }
}

private struct KOnAIChatVoiceEqualizerPillView: View {
    let isRecording: Bool
    let rmsLevel: CGFloat
    let isTtsSpeaking: Bool

    private static let barMultipliers: [CGFloat] = [0.35, 0.75, 1.0, 0.85, 0.55, 0.9, 0.4]

    private var barColor: Color {
        if isRecording { return Color.cyan }
        if isTtsSpeaking { return Color.green }
        return KOnAIChatTheme.httGold
    }

    private func barHeight(for mult: CGFloat) -> CGFloat {
        if isRecording { return 5.0 + 16.0 * rmsLevel * mult }
        if isTtsSpeaking { return 7.0 + 9.0 * mult }
        return 5.0
    }

    var body: some View {
        HStack(spacing: 3) {
            ForEach(Self.barMultipliers, id: \.self) { mult in
                RoundedRectangle(cornerRadius: 2)
                    .fill(barColor)
                    .frame(width: 3.5, height: barHeight(for: mult))
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 5)
        .background(Color.black.opacity(0.75))
        .cornerRadius(12)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(KOnAIChatTheme.httGold.opacity(0.6), lineWidth: 1))
    }
}

private struct KOnAIChatVoiceCallTranscriptAreaView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    let voiceCallTranscript: String
    let voiceCallSubmitted: Bool
    let onSubmit: () -> Void
    let onEndCall: () -> Void
    let onDismissSheet: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if !voiceCallTranscript.isEmpty {
                HStack(spacing: 8) {
                    Text("你说：\(voiceCallTranscript)")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundColor(.white)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if voiceInput.isRecording && !voiceCallSubmitted {
                        Button("发送", action: onSubmit)
                            .font(.system(size: 11, weight: .black))
                            .padding(.horizontal, 9).padding(.vertical, 5)
                            .background(KOnAIChatTheme.httGold)
                            .foregroundColor(.black)
                            .cornerRadius(8)
                    }
                }
                .padding(10)
                .background(KOnAIChatTheme.httCrimson.opacity(0.68))
                .cornerRadius(10)
            }
            if let lastReply = llm.messages.last(where: { !$0.isUser }) {
                KOnAIChatVoiceCallReplyBoxView(
                    llm: llm,
                    lastReply: lastReply,
                    onEndCall: onEndCall,
                    onDismissSheet: onDismissSheet
                )
            }
        }
        .padding(.horizontal, 16)
    }
}

private struct KOnAIChatVoiceCallPlaceRowView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let idx: Int
    let place: KOnAINearbyPlace
    let onEndCall: () -> Void
    let onDismissSheet: () -> Void

    var body: some View {
        let distLabel = place.distanceMeters < 1000 ? "\(Int(place.distanceMeters))m" : String(format: "%.1fkm", place.distanceMeters / 1000.0)
        HStack(spacing: 8) {
            Text("\(idx + 1). \(place.name) (\(distLabel))")
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.white)
                .lineLimit(1)
            Spacer()
            Button("一键导航") {
                onEndCall()
                llm.navigateToNearbyPlace(place)
                onDismissSheet()
            }
            .font(.system(size: 10, weight: .black))
            .padding(.horizontal, 8).padding(.vertical, 4)
            .background(Color.blue)
            .foregroundColor(.white)
            .cornerRadius(6)
        }
        .padding(6)
        .background(Color.white.opacity(0.08))
        .cornerRadius(8)
    }
}

private struct KOnAIChatVoiceCallReplyBoxView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let lastReply: KOnAIChatMessage
    let onEndCall: () -> Void
    let onDismissSheet: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text("\(lastReply.speakerName)：\(lastReply.text.isEmpty ? "思考中..." : lastReply.text)")
                    .font(.system(size: 13))
                    .foregroundColor(KOnAIChatTheme.httCream)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !lastReply.nearbyPlaces.isEmpty {
                    ForEach(Array(lastReply.nearbyPlaces.prefix(3).enumerated()), id: \.element.id) { idx, place in
                        KOnAIChatVoiceCallPlaceRowView(
                            llm: llm,
                            idx: idx,
                            place: place,
                            onEndCall: onEndCall,
                            onDismissSheet: onDismissSheet
                        )
                    }
                }
            }
        }
        .frame(maxHeight: 140)
        .padding(10)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(10)
    }
}

private struct KOnAIChatVoiceCallControlsRowView: View {
    let onInterrupt: () -> Void
    let onEndCall: () -> Void

    var body: some View {
        HStack(spacing: 14) {
            Button(action: onInterrupt) {
                Label("打断重说", systemImage: "hand.raised.fill")
                    .font(.system(size: 13, weight: .bold))
                    .padding(.horizontal, 14).padding(.vertical, 10)
                    .background(Color.blue.opacity(0.85))
                    .foregroundColor(.white)
                    .cornerRadius(20)
            }

            Button(action: onEndCall) {
                Label("结束对讲", systemImage: "phone.down.fill")
                    .font(.system(size: 13, weight: .bold))
                    .padding(.horizontal, 18).padding(.vertical, 10)
                    .background(Color.red)
                    .foregroundColor(.white)
                    .cornerRadius(20)
            }
        }
        .padding(.bottom, 18)
    }
}

// MARK: - Tab 1: On-Demand GGUF Model Manager & Memory
private struct KOnAIModelManagerTabView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    @ObservedObject var voiceInput: KOnVoiceInputManager
    @Binding var showFileImporter: Bool
    let dismissKeyboard: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                KOnAIVoiceRecognitionInfoCardView(voiceInput: voiceInput)
                KOnAITtsEngineConfigCardView(llm: llm, dismissKeyboard: dismissKeyboard)
                KOnAICloudProviderConfigCardView(llm: llm, dismissKeyboard: dismissKeyboard)
                KOnAIMemoryGuardStatusCardView(llm: llm)
                Text("📦 按需下载本地模型（不占安装包体积）")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
                ForEach(KOnLocalLLMManager.modelCatalog) { spec in
                    KOnAIModelCatalogRowView(llm: llm, spec: spec)
                }
                Button(action: { showFileImporter = true }) {
                    HStack {
                        Image(systemName: "folder.badge.plus")
                        Text("从手机文件导入本地 .gguf 模型")
                            .font(.system(size: 13, weight: .bold))
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 10)
                    .background(Color.white.opacity(0.1))
                    .foregroundColor(KOnAIChatTheme.httGold)
                    .cornerRadius(10)
                    .overlay(RoundedRectangle(cornerRadius: 10).stroke(KOnAIChatTheme.httGold.opacity(0.5), lineWidth: 1))
                }
                KOnAILongTermMemoriesSectionView(llm: llm)
            }
            .padding(12)
        }
    }
}

private struct KOnAIVoiceRecognitionInfoCardView: View {
    @ObservedObject var voiceInput: KOnVoiceInputManager

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("🎙️ 软件内语音录入（零成本 · 粤语/多语言）")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(KOnAIChatTheme.httGold)
            Text("当前语言：\(voiceInput.selectedLanguage.displayName)。全程嵌入本软件内实时转文字，不跳转外部应用、无需 API Key。")
                .font(.system(size: 11))
                .foregroundColor(KOnAIChatTheme.httCream.opacity(0.9))
            Text("离线多语言包：前往 iPhone「设置 → 通用 → 键盘 → 听写语言」勾选粤语/英语/日语等即可自动下载对应语言包。")
                .font(.system(size: 10.5))
                .foregroundColor(.gray)
        }
        .padding(12)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(12)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))
    }
}

private struct KOnAITtsFieldActionRowView: View {
    let placeholder: String
    @Binding var text: String
    let isURL: Bool
    let onSave: () -> Void
    let onClear: () -> Void
    let onTest: () -> Void

    var body: some View {
        HStack(spacing: 5) {
            TextField(placeholder, text: $text)
                .textFieldStyle(.plain)
                .autocorrectionDisabled(true)
                .textInputAutocapitalization(.never)
                .keyboardType(isURL ? .URL : .default)
                .font(.system(size: 11.5))
                .foregroundColor(.white)
                .padding(8)
                .background(Color.black.opacity(0.35))
                .cornerRadius(8)
            Button("粘贴") {
                if let clip = UIPasteboard.general.string {
                    text = clip.trimmingCharacters(in: .whitespacesAndNewlines)
                }
            }
            .font(.system(size: 11, weight: .bold))
            .padding(.horizontal, 8).padding(.vertical, 8)
            .background(KOnAIChatTheme.httGold)
            .foregroundColor(.black)
            .cornerRadius(8)
            Button("保存", action: onSave)
                .font(.system(size: 11, weight: .bold))
                .padding(.horizontal, 8).padding(.vertical, 8)
                .background(Color.green.opacity(0.85))
                .foregroundColor(.white)
                .cornerRadius(8)
            if !text.isEmpty {
                Button("清空", action: onClear)
                    .font(.system(size: 11, weight: .bold))
                    .padding(.horizontal, 7).padding(.vertical, 8)
                    .background(Color.gray.opacity(0.6))
                    .foregroundColor(.white)
                    .cornerRadius(8)
            }
            Button("测试", action: onTest)
                .font(.system(size: 11, weight: .bold))
                .padding(.horizontal, 8).padding(.vertical, 8)
                .background(Color.blue.opacity(0.8))
                .foregroundColor(.white)
                .cornerRadius(8)
        }
    }
}

private struct KOnAIVoicePackRowView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let pack: String

    var body: some View {
        HStack(spacing: 8) {
            Button(action: { llm.selectVoicePack(pack) }) {
                HStack(spacing: 6) {
                    Image(systemName: llm.activeVoicePackName == pack ? "checkmark.circle.fill" : "circle")
                        .foregroundColor(llm.activeVoicePackName == pack ? .green : .gray)
                    Text(pack)
                        .font(.system(size: 11))
                        .foregroundColor(.white)
                        .lineLimit(1)
                }
            }
            Spacer()
            Button(action: { llm.deleteVoicePack(pack) }) {
                HStack(spacing: 3) {
                    Image(systemName: "trash")
                    Text("删除")
                }
                .font(.system(size: 10.5, weight: .semibold))
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(Color.red.opacity(0.75))
                .foregroundColor(.white)
                .cornerRadius(6)
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 6)
        .background(Color.black.opacity(0.28))
        .cornerRadius(8)
    }
}

private struct KOnAITtsEngineConfigCardView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let dismissKeyboard: () -> Void
    @State private var customTtsUrlDraft: String = ""
    @State private var cloudTtsSecretDraft: String = ""
    @State private var showVoicePackImporter: Bool = false

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("🎭 角色情感音色与克隆音引擎（iOS 15/16 兼容 · 零费用）")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(KOnAIChatTheme.httGold)
            Text("已自动开启情感语调引擎。填写「专属云端语音密钥」或你自己的硅基流动 sk- Key 即可启用云端轻音五人原声；留空则自动走手机离线语音：")
                .font(.system(size: 11))
                .foregroundColor(KOnAIChatTheme.httCream.opacity(0.9))

            KOnAITtsFieldActionRowView(
                placeholder: "云端轻音密钥 或 硅基流动 sk- Key（留空用离线）",
                text: $cloudTtsSecretDraft,
                isURL: false,
                onSave: { dismissKeyboard(); llm.saveCloudTtsSecret(cloudTtsSecretDraft) },
                onClear: { dismissKeyboard(); cloudTtsSecretDraft = ""; llm.saveCloudTtsSecret("") },
                onTest: { dismissKeyboard(); llm.saveCloudTtsSecret(cloudTtsSecretDraft); llm.testCustomTtsServer() }
            )

            KOnAITtsFieldActionRowView(
                placeholder: "留空则用手机本地语音，或填远程语音接口",
                text: $customTtsUrlDraft,
                isURL: true,
                onSave: { dismissKeyboard(); llm.saveCustomTtsConfig(url: customTtsUrlDraft, emotionInterjection: llm.enableEmotionInterjection) },
                onClear: { dismissKeyboard(); customTtsUrlDraft = ""; llm.saveCustomTtsConfig(url: "", emotionInterjection: llm.enableEmotionInterjection) },
                onTest: { dismissKeyboard(); llm.saveCustomTtsConfig(url: customTtsUrlDraft, emotionInterjection: llm.enableEmotionInterjection); llm.testCustomTtsServer() }
            )

            HStack(spacing: 8) {
                Button(action: { showVoicePackImporter = true }) {
                    HStack(spacing: 4) {
                        Image(systemName: "waveform.badge.plus")
                        Text("导入本地 .onnx / .zip 音色包")
                    }
                    .font(.system(size: 11, weight: .bold))
                    .padding(.horizontal, 10).padding(.vertical, 7)
                    .background(Color.white.opacity(0.12))
                    .foregroundColor(KOnAIChatTheme.httGold)
                    .cornerRadius(8)
                }
                if !llm.installedVoicePacks.isEmpty {
                    Text("已导入 \(llm.installedVoicePacks.count) 个")
                        .font(.system(size: 10.5))
                        .foregroundColor(.green)
                }
            }

            if !llm.installedVoicePacks.isEmpty {
                VStack(spacing: 6) {
                    ForEach(llm.installedVoicePacks, id: \.self) { pack in
                        KOnAIVoicePackRowView(llm: llm, pack: pack)
                    }
                }
            }

            if !llm.voicePackStatusMessage.isEmpty {
                Text(llm.voicePackStatusMessage)
                    .font(.system(size: 10.5))
                    .foregroundColor(KOnAIChatTheme.httGold)
            }
        }
        .padding(12)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(12)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(KOnAIChatTheme.httGold.opacity(0.45), lineWidth: 1))
        .onAppear {
            customTtsUrlDraft = llm.customTtsEndpointUrl
            cloudTtsSecretDraft = llm.cloudTtsSecretOrKey
        }
        .fileImporter(isPresented: $showVoicePackImporter, allowedContentTypes: [.data, .zip]) { result in
            if case .success(let url) = result {
                llm.importLocalVoicePack(from: url)
            }
        }
    }
}

private struct KOnAICloudProviderConfigCardView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let dismissKeyboard: () -> Void
    @State private var apiKeyDraft: String = ""
    @State private var baseUrlDraft: String = ""
    @State private var modelNameDraft: String = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("☁️ 云端大模型 API Key（Gemini / 豆包 / DeepSeek）")
                .font(.system(size: 13, weight: .bold))
                .foregroundColor(KOnAIChatTheme.httGold)

            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(CloudAIProvider.allCases) { prov in
                        Button(action: {
                            llm.selectCloudProvider(prov)
                            baseUrlDraft = llm.cloudBaseUrl
                            modelNameDraft = llm.cloudModelName
                        }) {
                            Text(prov.label)
                                .font(.system(size: 11, weight: .bold))
                                .padding(.horizontal, 10)
                                .padding(.vertical, 6)
                                .background(llm.cloudProvider == prov ? KOnAIChatTheme.httCrimson : Color.white.opacity(0.1))
                                .foregroundColor(.white)
                                .cornerRadius(8)
                        }
                    }
                }
            }

            Text(llm.isCloudActive ? "当前生效：☁️ \(llm.cloudProvider.label)（点上方「本地 Qwen2.5」可随时切回离线模型）" : "当前生效：📱 本地离线 Qwen2.5（不消耗云端 API 额度）")
                .font(.system(size: 11))
                .foregroundColor(llm.isCloudActive ? Color.green : KOnAIChatTheme.httCream)

            if llm.cloudProvider != .local {
                KOnAICloudCredentialsFormView(
                    llm: llm,
                    apiKeyDraft: $apiKeyDraft,
                    baseUrlDraft: $baseUrlDraft,
                    modelNameDraft: $modelNameDraft,
                    dismissKeyboard: dismissKeyboard
                )
            }
        }
        .padding(12)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(12)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(KOnAIChatTheme.httGold.opacity(0.35), lineWidth: 1))
        .onAppear {
            apiKeyDraft = llm.cloudApiKey
            baseUrlDraft = llm.cloudBaseUrl
            modelNameDraft = llm.cloudModelName
        }
    }
}

private struct KOnAICloudCredentialsFormView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    @Binding var apiKeyDraft: String
    @Binding var baseUrlDraft: String
    @Binding var modelNameDraft: String
    let dismissKeyboard: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                TextField("填入 API Key", text: $apiKeyDraft)
                    .textFieldStyle(.plain)
                    .autocorrectionDisabled(true)
                    .textInputAutocapitalization(.never)
                    .font(.system(size: 12))
                    .foregroundColor(.white)
                    .padding(8)
                    .background(Color.black.opacity(0.35))
                    .cornerRadius(8)
                    .overlay(RoundedRectangle(cornerRadius: 8).stroke(KOnAIChatTheme.httGold.opacity(0.4), lineWidth: 1))
                Button("粘贴") {
                    if let clip = UIPasteboard.general.string {
                        apiKeyDraft = clip.trimmingCharacters(in: .whitespacesAndNewlines)
                    }
                }
                .font(.system(size: 11, weight: .bold))
                .foregroundColor(.black)
                .padding(.horizontal, 10).padding(.vertical, 8)
                .background(KOnAIChatTheme.httGold)
                .cornerRadius(8)
            }

            TextField("模型名 / 豆包接入点 ID (ep-...)", text: $modelNameDraft)
                .textFieldStyle(.plain)
                .autocorrectionDisabled(true)
                .textInputAutocapitalization(.never)
                .font(.system(size: 12))
                .foregroundColor(.white)
                .padding(8)
                .background(Color.black.opacity(0.35))
                .cornerRadius(8)
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.2), lineWidth: 1))

            if llm.cloudProvider != .gemini {
                HStack(spacing: 6) {
                    TextField("API Base URL", text: $baseUrlDraft)
                        .textFieldStyle(.plain)
                        .autocorrectionDisabled(true)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        .font(.system(size: 12))
                        .foregroundColor(.white)
                        .padding(8)
                        .background(Color.black.opacity(0.35))
                        .cornerRadius(8)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.2), lineWidth: 1))
                    Button("粘贴") {
                        if let clip = UIPasteboard.general.string {
                            baseUrlDraft = clip.trimmingCharacters(in: .whitespacesAndNewlines)
                        }
                    }
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(.white)
                    .padding(.horizontal, 10).padding(.vertical, 8)
                    .background(Color.white.opacity(0.16))
                    .cornerRadius(8)
                }
            }

            HStack(spacing: 8) {
                Button(action: {
                    dismissKeyboard()
                    llm.saveCloudConfig(provider: llm.cloudProvider, apiKey: apiKeyDraft, baseUrl: baseUrlDraft, modelName: modelNameDraft)
                }) {
                    Text("保存启用")
                        .font(.system(size: 12, weight: .bold))
                        .frame(maxWidth: .infinity).padding(.vertical, 8)
                        .background(Color(red: 0.18, green: 0.49, blue: 0.2))
                        .foregroundColor(.white).cornerRadius(8)
                }
                Button(action: {
                    dismissKeyboard()
                    llm.saveCloudConfig(provider: llm.cloudProvider, apiKey: apiKeyDraft, baseUrl: baseUrlDraft, modelName: modelNameDraft)
                    llm.testCloudConnection()
                }) {
                    Text("保存并测试连接")
                        .font(.system(size: 12, weight: .bold))
                        .frame(maxWidth: .infinity).padding(.vertical, 8)
                        .background(Color.blue.opacity(0.8))
                        .foregroundColor(.white).cornerRadius(8)
                }
            }

            if !llm.cloudTestStatus.isEmpty {
                Text(llm.cloudTestStatus)
                    .font(.system(size: 11))
                    .foregroundColor(KOnAIChatTheme.httGold)
            }
        }
    }
}

private struct KOnAIMemoryGuardStatusCardView: View {
    @ObservedObject var llm: KOnLocalLLMManager

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("📱 设备 \(String(format: "%.1f", llm.devicePhysicalRamGB))GB · 可用约 \(llm.liveAvailableMemoryMB)MB")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
                Spacer()
                Text("上下文上限：\(llm.maxContextTurns) 轮")
                    .font(.system(size: 11))
                    .foregroundColor(.gray)
            }
            Text(llm.statusMessage)
                .font(.system(size: 12))
                .foregroundColor(KOnAIChatTheme.httCream)
            Toggle("低内存保护（退出茶会 90 秒后自动释放模型）", isOn: $llm.lowMemoryGuardEnabled)
                .font(.system(size: 12))
                .foregroundColor(.white)
                .tint(KOnAIChatTheme.httCrimson)
        }
        .padding(12)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(12)
    }
}

private struct KOnAIModelCatalogRowView: View {
    @ObservedObject var llm: KOnLocalLLMManager
    let spec: LocalGGUFModelSpec

    var body: some View {
        let isInstalled = llm.installedModels.contains(spec.fileName)
        let isActive = llm.activeModelFileName == spec.fileName && llm.activeModelLoaded
        let isDownloading = llm.downloadingModelId == spec.id

        VStack(alignment: .leading, spacing: 6) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(spec.displayName)
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(.white)
                    Text(spec.subtitle)
                        .font(.system(size: 11))
                        .foregroundColor(.gray)
                }
                Spacer()
                Text(spec.sizeLabel)
                    .font(.system(size: 11, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
            }

            if isDownloading {
                ProgressView(value: llm.downloadProgress)
                    .tint(KOnAIChatTheme.httGold)
                HStack {
                    Text("下载中 \(Int(llm.downloadProgress * 100))%")
                        .font(.system(size: 11))
                        .foregroundColor(KOnAIChatTheme.httCream)
                    Spacer()
                    Button("取消") { llm.cancelDownload() }
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.red)
                }
            } else if isInstalled {
                HStack(spacing: 8) {
                    Button(isActive ? "✓ 已挂载 (点击释放)" : "挂载启用") {
                        if isActive { llm.unloadModelFromMemory() }
                        else { llm.loadModelIntoMemory(fileName: spec.fileName) }
                    }
                    .font(.system(size: 12, weight: .bold))
                    .padding(.horizontal, 10).padding(.vertical, 6)
                    .background(isActive ? Color.green.opacity(0.75) : KOnAIChatTheme.httCrimson)
                    .foregroundColor(.white).cornerRadius(8)

                    Button("删除释放空间") { llm.deleteModel(fileName: spec.fileName) }
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.red.opacity(0.85))
                }
            } else {
                Button("⬇️ 一键下载 (.gguf)") { llm.startDownload(spec: spec) }
                    .font(.system(size: 12, weight: .bold))
                    .padding(.horizontal, 12).padding(.vertical, 6)
                    .background(KOnAIChatTheme.httCrimson)
                    .foregroundColor(.white).cornerRadius(8)
                    .disabled(llm.downloadingModelId != nil)
            }
        }
        .padding(12)
        .background(KOnAIChatTheme.cardBg)
        .cornerRadius(12)
    }
}

private struct KOnAILongTermMemoriesSectionView: View {
    @ObservedObject var llm: KOnLocalLLMManager

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("📝 茶会本地长期记忆（\(llm.memories.count) 条）")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(KOnAIChatTheme.httGold)
                Spacer()
                if !llm.memories.isEmpty {
                    Button("清空") { llm.clearMemories() }
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.red)
                }
            }
            if llm.memories.isEmpty {
                Text("对话中说“记住我喜欢…”即可自动存入本地小本本。")
                    .font(.system(size: 11))
                    .foregroundColor(.gray)
            } else {
                ForEach(llm.memories, id: \.self) { m in
                    Text("• \(m)")
                        .font(.system(size: 12))
                        .foregroundColor(KOnAIChatTheme.httCream)
                        .padding(.vertical, 2)
                }
            }
        }
    }
}


// MARK: - In-App Zero-Cost System Voice Recognition (Apple Speech Framework)
enum KOnVoiceInputLanguage: String, CaseIterable, Identifiable {
    case cantoneseHK = "zh-HK"
    case mandarinCN = "zh-CN"
    case traditionalTW = "zh-TW"
    case englishUS = "en-US"
    case japaneseJP = "ja-JP"

    var id: String { rawValue }
    var shortLabel: String {
        switch self {
        case .cantoneseHK: return "粤语"
        case .mandarinCN: return "普通话"
        case .traditionalTW: return "繁體"
        case .englishUS: return "EN"
        case .japaneseJP: return "日本語"
        }
    }
    var displayName: String {
        switch self {
        case .cantoneseHK: return "粤语 / 广东话 (zh-HK)"
        case .mandarinCN: return "普通话 (zh-CN)"
        case .traditionalTW: return "繁體中文 (zh-TW)"
        case .englishUS: return "English (en-US)"
        case .japaneseJP: return "日本語 (ja-JP)"
        }
    }
}

final class KOnVoiceInputManager: NSObject, ObservableObject {
    @Published var isRecording: Bool = false
    @Published var rmsLevel: CGFloat = 0.0
    @Published var statusMessage: String = ""
    @Published var selectedLanguage: KOnVoiceInputLanguage = .cantoneseHK

    private var audioEngine: AVAudioEngine?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var speechRecognizer: SFSpeechRecognizer?
    private var onTextUpdate: ((String) -> Void)?

    override init() {
        super.init()
        if let rawLang = UserDefaults.standard.string(forKey: "htt_voice_lang"),
           let l = KOnVoiceInputLanguage(rawValue: rawLang) {
            selectedLanguage = l
        }
    }

    func setLanguage(_ lang: KOnVoiceInputLanguage) {
        selectedLanguage = lang
        UserDefaults.standard.set(lang.rawValue, forKey: "htt_voice_lang")
    }

    func startRecording(onUpdate: @escaping (String) -> Void) {
        stopRecording()
        self.onTextUpdate = onUpdate
        self.statusMessage = ""

        // Crash Guard: verify Info.plist contains both privacy keys before touching TCC audio/speech APIs
        let hasMicDesc = Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription") != nil
        let hasSpeechDesc = Bundle.main.object(forInfoDictionaryKey: "NSSpeechRecognitionUsageDescription") != nil
        guard hasMicDesc && hasSpeechDesc else {
            self.statusMessage = "安装包缺少麦克风/语音权限声明，请用最新构建的 IPA 覆盖安装即可正常使用"
            return
        }

        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] micGranted in
            DispatchQueue.main.async {
                guard let self = self else { return }
                guard micGranted else {
                    self.statusMessage = "请在系统设置中开启麦克风权限"
                    return
                }
                SFSpeechRecognizer.requestAuthorization { authStatus in
                    DispatchQueue.main.async {
                        if authStatus == .authorized {
                            self.startAppleSpeechSession()
                        } else {
                            self.statusMessage = "请在系统设置中开启语音识别权限"
                        }
                    }
                }
            }
        }
    }

    private func startAppleSpeechSession() {
        let locale = Locale(identifier: selectedLanguage.rawValue)
        let recognizer = SFSpeechRecognizer(locale: locale) ?? SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
        guard let recognizer = recognizer, recognizer.isAvailable else {
            statusMessage = "当前语音识别暂不可用，请检查网络或下载系统离线听写语言包"
            return
        }
        self.speechRecognizer = recognizer

        do {
            // Deactivate first to clear any stale .playback / CarPlay / Bluetooth A2DP route that causes -10868
            let session = AVAudioSession.sharedInstance()
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .duckOthers])
            try session.setActive(true, options: .notifyOthersOnDeactivation)

            let engine = AVAudioEngine()
            self.audioEngine = engine

            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            if #available(iOS 13.0, *) {
                req.requiresOnDeviceRecognition = false
            }
            self.recognitionRequest = req

            let inputNode = engine.inputNode
            let hwFmt = inputNode.outputFormat(forBus: 0)
            let tapFmt: AVAudioFormat? = (hwFmt.sampleRate > 0 && hwFmt.channelCount > 0) ? hwFmt : nil
            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: tapFmt) { [weak self] buffer, _ in
                self?.recognitionRequest?.append(buffer)
                if let ch = buffer.floatChannelData?[0] {
                    let frames = Int(buffer.frameLength)
                    var sum: Float = 0
                    for i in stride(from: 0, to: frames, by: 4) {
                        sum += ch[i] * ch[i]
                    }
                    let rms = sqrt(sum / max(1, Float(frames / 4)))
                    let norm = CGFloat(min(1.0, max(0.0, rms * 14.0)))
                    DispatchQueue.main.async { self?.rmsLevel = norm }
                }
            }

            engine.prepare()
            try engine.start()
            isRecording = true

            recognitionTask = recognizer.recognitionTask(with: req) { [weak self] result, error in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    if let res = result {
                        self.onTextUpdate?(res.bestTranscription.formattedString)
                        if res.isFinal {
                            self.stopRecording()
                        }
                    }
                    if let err = error, self.isRecording {
                        self.statusMessage = "识别已结束：\(err.localizedDescription)"
                        self.stopRecording()
                    }
                }
            }
        } catch {
            statusMessage = "启动录音失败：\(error.localizedDescription)"
            stopRecording()
        }
    }

    func finishRecordingGracefully() {
        if let engine = audioEngine {
            if engine.isRunning { engine.stop() }
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil
        recognitionRequest?.endAudio()
        isRecording = false
        rmsLevel = 0.0
    }

    func stopRecording() {
        let wasActive = isRecording || audioEngine != nil || recognitionTask != nil || recognitionRequest != nil
        if let engine = audioEngine {
            if engine.isRunning { engine.stop() }
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        isRecording = false
        rmsLevel = 0.0
        guard wasActive else { return }
        let session = AVAudioSession.sharedInstance()
        if !KOnMusicManager.shared.isPlaying {
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
        }
        try? session.setCategory(.playback, mode: .default, options: KOnMusicManager.shared.isPlaying ? [] : [.mixWithOthers])
        try? session.setActive(true)
        KOnMusicManager.shared.resumeIfNeededAfterSessionChange()
    }
}
