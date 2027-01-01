import React, { useState, useMemo } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  View,
  StatusBar,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { ClerkProvider, useAuth, useSignIn, useUser } from "@clerk/expo";
import { tokenCache } from "@clerk/expo/token-cache";
import { fetch as nativeFetch } from "expo/fetch";
import { service, origin } from "./src/client";
import { preview } from "./src/preview";
import {
  Action,
  Bird,
  Card,
  Field,
  Label,
  PaletteProvider,
  usePalette,
  s,
} from "./src/theme";
import { Home } from "./src/Home";

const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
const base = process.env.EXPO_PUBLIC_API_URL;
function Login() {
  const { signIn, fetchStatus } = useSignIn();
  const [email, setEmail] = useState(""),
    [code, setCode] = useState(""),
    [sent, setSent] = useState(false),
    [issue, setIssue] = useState("");
  const pending = fetchStatus === "fetching";
  async function submit() {
    setIssue("");
    try {
      if (!sent) {
        const result = await signIn.emailCode.sendCode({
          emailAddress: email.trim(),
        });
        if (result.error) throw Error();
        setSent(true);
      } else {
        const result = await signIn.emailCode.verifyCode({ code: code.trim() });
        if (result.error) throw Error();
        if (signIn.status !== "complete") {
          setIssue(
            "Your account needs another verification step. Complete it on the web.",
          );
          return;
        }
        const final = await signIn.finalize();
        if (final.error) throw Error();
      }
    } catch {
      setIssue(
        sent
          ? "Check the code or request another."
          : "Check your email and connection. Email codes must be enabled for this account.",
      );
    }
  }
  return (
    <View style={{ flex: 1, padding: 25, justifyContent: "center", gap: 18 }}>
      <Bird />
      <Label style={s.title}>Welcome to Hedwigs</Label>
      <Card>
        <Label>
          {sent
            ? "Enter the code sent to " + email
            : "Sign in to your existing account"}
        </Label>
        {sent ? (
          <Field
            autoFocus
            keyboardType="number-pad"
            autoComplete="one-time-code"
            value={code}
            onChangeText={setCode}
            placeholder="Email code"
          />
        ) : (
          <Field
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            placeholder="Email address"
            value={email}
            onChangeText={setEmail}
          />
        )}
        {!!issue && <Label>{issue}</Label>}
        <Action
          name={sent ? "Sign in" : "Send code"}
          primary
          disabled={pending || !(sent ? code : email).trim()}
          onPress={() => void submit()}
        />
        {sent && (
          <Action
            name="Start over"
            disabled={pending}
            onPress={() => {
              setIssue("");
              setCode("");
              setSent(false);
              void signIn.reset();
            }}
          />
        )}
      </Card>
    </View>
  );
}
function Session({ url }: { url: string }) {
  const { isLoaded, isSignedIn, userId, orgId, sessionId, getToken, signOut } = useAuth();
  const { user } = useUser();
  const client = useMemo(
    () =>
      service(url, () => getToken(), nativeFetch as unknown as typeof fetch),
    [url, getToken, userId, orgId],
  );
  if (!isLoaded) return <ActivityIndicator style={s.fill} />;
  if (!isSignedIn) return <Login />;
  return (
    <Home
      key={JSON.stringify([userId, orgId,sessionId])}
      url={url}
      api={client}
      name={user?.firstName ?? "there"}
      workspace={Boolean(orgId)}
      logout={() => signOut()}
    />
  );
}
export default function App() {
  return (
    <PaletteProvider>
      <Root />
    </PaletteProvider>
  );
}
function Root() {
  const p = usePalette();
  let url = "";
  try {
    url = origin(base ?? "", __DEV__);
  } catch {
    /* show configuration state below */
  }
  const configured = !!key && !!url;
  return (
    <SafeAreaProvider>
      <StatusBar barStyle={p.dark ? "light-content" : "dark-content"} />
      <SafeAreaView style={{ flex: 1, backgroundColor: p.paper }}>
        <KeyboardAvoidingView
          style={s.fill}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          {configured ? (
            <ClerkProvider publishableKey={key} tokenCache={tokenCache}>
              <Session url={url} />
            </ClerkProvider>
          ) : base || key ? (
            <Card>
              <Label>
                Set both Expo public variables with a trusted HTTPS server and a
                Clerk publishable key, then restart Metro.
              </Label>
            </Card>
          ) : (
            <Home api={preview} name="Mayank" url="" />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
