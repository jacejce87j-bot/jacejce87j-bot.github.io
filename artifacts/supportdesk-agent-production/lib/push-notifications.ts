import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { fetchWithFallback } from "@/lib/api";
import { tokenStorage } from "@/lib/storage";

const PUSH_TOKEN_KEY = "expoPushToken";

export async function registerAssignmentPushNotifications(authToken: string): Promise<void> {
  if (Platform.OS === "web") return;

  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("ticket-assignments", {
      name: "Ticket assignments",
      importance: Notifications.AndroidImportance.DEFAULT,
    });
  }

  const currentPermission = await Notifications.getPermissionsAsync();
  const permission = currentPermission.status === "granted"
    ? currentPermission
    : await Notifications.requestPermissionsAsync();

  if (permission.status !== "granted") {
    await unregisterAssignmentPushNotifications(authToken);
    return;
  }

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error("Expo project ID is missing from app configuration.");

  const pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const response = await fetchWithFallback("/api/agents/push-token", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${authToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ token: pushToken }),
  });

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error || `Push token registration failed (HTTP ${response.status}).`);
  }

  await tokenStorage.setItem(PUSH_TOKEN_KEY, pushToken);
}

export async function unregisterAssignmentPushNotifications(authToken: string): Promise<void> {
  let pushToken: string | null;
  try {
    pushToken = await tokenStorage.getItem(PUSH_TOKEN_KEY);
  } catch (error) {
    console.warn("Could not read this device's push token:", error);
    return;
  }
  if (!pushToken) return;

  try {
    const response = await fetchWithFallback("/api/agents/push-token", {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${authToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token: pushToken }),
    });

    if (!response.ok) {
      console.warn(`Push token deregistration failed (HTTP ${response.status}).`);
    }
  } catch (error) {
    console.warn("Could not deregister this device's push token:", error);
  } finally {
    try {
      await tokenStorage.deleteItem(PUSH_TOKEN_KEY);
    } catch (error) {
      console.warn("Could not clear this device's stored push token:", error);
    }
  }
}
