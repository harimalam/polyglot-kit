import { useGenerate, useGenerateStream } from "@kit/features";
import { colors, radii, spacing } from "@kit/tokens";
import { useState } from "react";
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	TextInput,
	useColorScheme,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Providers } from "@/components/providers";

function GenerateDemo() {
	const palette = colors[useColorScheme() === "dark" ? "dark" : "light"];
	const [prompt, setPrompt] = useState("hello from the mobile app");
	const generate = useGenerate();
	const stream = useGenerateStream();

	const button = [styles.button, { backgroundColor: palette.primary }];
	const buttonText = { color: palette.primaryForeground };

	return (
		<SafeAreaView style={{ flex: 1, backgroundColor: palette.background }}>
			<ScrollView contentContainerStyle={styles.content}>
				<Text style={[styles.title, { color: palette.foreground }]}>
					AI demo (mobile)
				</Text>
				<Text style={{ color: palette.mutedForeground }}>
					Same hooks as the web app, colours from @kit/tokens.
				</Text>
				<TextInput
					value={prompt}
					onChangeText={setPrompt}
					multiline
					style={[
						styles.input,
						{ borderColor: palette.border, color: palette.foreground },
					]}
				/>
				<Pressable
					style={button}
					disabled={generate.isPending || !prompt}
					onPress={() => generate.mutate({ prompt })}
				>
					<Text style={buttonText}>Generate</Text>
				</Pressable>
				<Pressable
					style={button}
					disabled={stream.isStreaming || !prompt}
					onPress={() => stream.start({ prompt })}
				>
					<Text style={buttonText}>
						{stream.isStreaming ? "Streaming…" : "Stream"}
					</Text>
				</Pressable>
				{generate.data && (
					<Text style={{ color: palette.foreground }}>
						{generate.data.text} ({generate.data.model})
					</Text>
				)}
				{!!stream.text && (
					<Text style={{ color: palette.foreground }}>{stream.text}</Text>
				)}
				{(generate.error || stream.error) && (
					<Text style={{ color: palette.danger }}>
						{(generate.error ?? stream.error)?.message}
					</Text>
				)}
			</ScrollView>
		</SafeAreaView>
	);
}

export default function DemoScreen() {
	return (
		<Providers>
			<GenerateDemo />
		</Providers>
	);
}

const styles = StyleSheet.create({
	content: { padding: spacing.lg, gap: spacing.md },
	title: { fontSize: 28, fontWeight: "600" },
	input: {
		borderWidth: 1,
		borderRadius: radii.md,
		padding: spacing.md,
		minHeight: 80,
	},
	button: {
		borderRadius: radii.md,
		padding: spacing.md,
		alignItems: "center",
	},
});
