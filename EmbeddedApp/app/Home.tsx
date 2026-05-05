import {
  StyleSheet,
  View,
  TouchableOpacity,
  ScrollView,
  Alert,
  TextInput,
  Modal,
  ActivityIndicator,
  RefreshControl,
} from "react-native";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { useState, useEffect, useRef } from "react";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";

// ENV variables
const ESP32_IP = process.env.EXPO_PUBLIC_ESP32_IP || "10.84.92.70";
const ESP32_PORT = process.env.EXPO_PUBLIC_ESP32_PORT || "80";

interface Alarm {
  id: string;
  hour: number;
  minute: number;
  hour12: number;
  ampm: "AM" | "PM";
}

const HOURS = Array.from({ length: 12 }, (_, index) => index + 1);
const MINUTES = Array.from({ length: 60 }, (_, index) => index);
const PERIODS: Array<"AM" | "PM"> = ["AM", "PM"];
const PICKER_ITEM_HEIGHT = 42;
const PICKER_VISIBLE_HEIGHT = 222;
const PICKER_PADDING_VERTICAL =
  (PICKER_VISIBLE_HEIGHT - PICKER_ITEM_HEIGHT) / 2;

export default function HomeScreen() {
  const [isHardwareConnected, setIsHardwareConnected] = useState(false);
  const [esp32Ip, setEsp32Ip] = useState(ESP32_IP);
  const [showIpModal, setShowIpModal] = useState(false);
  const [showTimeModal, setShowTimeModal] = useState(false);
  const [isAlarmRinging, setIsAlarmRinging] = useState(false);
  const [ringingAlarm, setRingingAlarm] = useState<Alarm | null>(null);
  const [isStoppingAlarm, setIsStoppingAlarm] = useState(false);
  const [isSnoozingAlarm, setIsSnoozingAlarm] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [alarms, setAlarms] = useState<Alarm[]>([
    { id: "1", hour: 7, minute: 0, hour12: 7, ampm: "AM" },
    { id: "2", hour: 21, minute: 0, hour12: 9, ampm: "PM" },
  ]);

  const [selectedHour12, setSelectedHour12] = useState(7);
  const [selectedMinute, setSelectedMinute] = useState(0);
  const [selectedAmPm, setSelectedAmPm] = useState<"AM" | "PM">("AM");
  const [editingAlarmId, setEditingAlarmId] = useState<string | null>(null);

  const hourScrollRef = useRef<ScrollView>(null);
  const minuteScrollRef = useRef<ScrollView>(null);
  const ampmScrollRef = useRef<ScrollView>(null);

  const updatePickerSelection = (
    type: "hour" | "minute" | "period",
    offsetY: number,
  ) => {
    const index = Math.round(offsetY / PICKER_ITEM_HEIGHT);

    if (type === "hour" && index >= 0 && index < HOURS.length) {
      setSelectedHour12(HOURS[index]);
      Haptics.selectionAsync();
      return;
    }

    if (type === "minute" && index >= 0 && index < MINUTES.length) {
      setSelectedMinute(MINUTES[index]);
      Haptics.selectionAsync();
      return;
    }

    if (type === "period" && index >= 0 && index < PERIODS.length) {
      setSelectedAmPm(PERIODS[index]);
      Haptics.selectionAsync();
    }
  };

  const openEditModal = (alarm: Alarm) => {
    // pre-fill pickers
    const { hour12, ampm } = convertTo12Hour(alarm.hour);
    setSelectedHour12(hour12);
    setSelectedMinute(alarm.minute);
    setSelectedAmPm(ampm);
    setEditingAlarmId(alarm.id);
    setShowTimeModal(true);

    // scroll pickers to values after modal opens
    setTimeout(() => {
      const hourIndex = HOURS.indexOf(hour12);
      const ampmIndex = PERIODS.indexOf(ampm);
      if (hourScrollRef.current && hourIndex >= 0) {
        hourScrollRef.current.scrollTo({
          y: hourIndex * PICKER_ITEM_HEIGHT,
          animated: false,
        });
      }
      if (minuteScrollRef.current) {
        minuteScrollRef.current.scrollTo({
          y: alarm.minute * PICKER_ITEM_HEIGHT,
          animated: false,
        });
      }
      if (ampmScrollRef.current && ampmIndex >= 0) {
        ampmScrollRef.current.scrollTo({
          y: ampmIndex * PICKER_ITEM_HEIGHT,
          animated: false,
        });
      }
    }, 80);
  };

  const baseURL = `http://${esp32Ip}:${ESP32_PORT}`;

  useEffect(() => {
    checkHardwareConnection();
    // Check alarm status more frequently (every 2 seconds)
    const interval = setInterval(checkAlarmStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  const convertTo24Hour = (hour12: number, ampm: "AM" | "PM"): number => {
    if (ampm === "AM") return hour12 === 12 ? 0 : hour12;
    return hour12 === 12 ? 12 : hour12 + 12;
  };

  const convertTo12Hour = (
    hour24: number,
  ): { hour12: number; ampm: "AM" | "PM" } => {
    if (hour24 === 0) return { hour12: 12, ampm: "AM" };
    if (hour24 < 12) return { hour12: hour24, ampm: "AM" };
    if (hour24 === 12) return { hour12: 12, ampm: "PM" };
    return { hour12: hour24 - 12, ampm: "PM" };
  };

  const formatTimeDisplay = (
    hour12: number,
    minute: number,
    ampm: "AM" | "PM",
  ): string => {
    return `${hour12}:${minute.toString().padStart(2, "0")} ${ampm}`;
  };

  const checkHardwareConnection = async () => {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3000);
      const response = await fetch(`${baseURL}/status`, {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      setIsHardwareConnected(response.ok);
      if (response.ok) {
        const text = await response.text();
        console.log("Status:", text);
        try {
          const data = JSON.parse(text);
          const ringing = data.alarmActive === true;
          setIsAlarmRinging(ringing);

          // Find which alarm is ringing based on the current time from ESP32
          if (
            ringing &&
            data.currentHour !== undefined &&
            data.currentMinute !== undefined
          ) {
            const ringingAlarmObj = alarms.find(
              (a) =>
                a.hour === data.currentHour && a.minute === data.currentMinute,
            );
            setRingingAlarm(ringingAlarmObj || null);
          } else {
            setRingingAlarm(null);
          }

          console.log("Alarm active from status:", ringing);
        } catch (e) {
          console.log("Failed to parse JSON");
        }
      }
    } catch (error) {
      setIsHardwareConnected(false);
      console.log("Connection failed");
    }
  };

  const checkAlarmStatus = async () => {
    if (!isHardwareConnected) return;
    try {
      const response = await fetch(`${baseURL}/status`);
      if (response.ok) {
        const text = await response.text();
        console.log("Status check response:", text);
        try {
          const data = JSON.parse(text);
          const ringing = data.alarmActive === true;

          if (ringing !== isAlarmRinging) {
            console.log(
              "Alarm state changed:",
              ringing ? "RINGING" : "STOPPED",
            );
            setIsAlarmRinging(ringing);

            // Find which alarm is ringing
            if (
              ringing &&
              data.currentHour !== undefined &&
              data.currentMinute !== undefined
            ) {
              const ringingAlarmObj = alarms.find(
                (a) =>
                  a.hour === data.currentHour &&
                  a.minute === data.currentMinute,
              );
              setRingingAlarm(ringingAlarmObj || null);
            } else {
              setRingingAlarm(null);
            }
          }
        } catch (e) {
          console.log("Failed to parse JSON");
        }
      }
    } catch (error) {
      console.log("Failed to check alarm status");
    }
  };

  const stopAlarm = async () => {
    if (!isHardwareConnected) {
      Alert.alert("Error", "Hardware not connected");
      return;
    }

    setIsStoppingAlarm(true);
    try {
      const url = `${baseURL}/stop-alarm`;
      console.log("Stopping alarm at:", url);
      const response = await fetch(url);
      const result = await response.text();
      console.log("Stop alarm response:", result);

      if (response.ok) {
        setIsAlarmRinging(false);
        setRingingAlarm(null);
        Alert.alert("Success", "Alarm stopped");
      } else {
        Alert.alert("Error", "Failed to stop alarm");
      }
    } catch (error) {
      console.error("Error stopping alarm:", error);
      Alert.alert("Error", "Could not communicate with ESP32");
    } finally {
      setIsStoppingAlarm(false);
    }
  };

  const snoozeAlarm = async (minutes: number = 5) => {
    if (!isHardwareConnected) {
      Alert.alert("Error", "Hardware not connected");
      return;
    }

    setIsSnoozingAlarm(true);
    try {
      const url = `${baseURL}/snooze-alarm?minutes=${minutes}`;
      console.log("Snoozing alarm at:", url);
      const response = await fetch(url);
      const result = await response.text();
      console.log("Snooze alarm response:", result);

      if (response.ok) {
        setIsAlarmRinging(false);
        setRingingAlarm(null);
        Alert.alert("Success", `Alarm snoozed for ${minutes} minutes`);
      } else {
        Alert.alert("Error", "Failed to snooze alarm");
      }
    } catch (error) {
      console.error("Error snoozing alarm:", error);
      Alert.alert("Error", "Could not communicate with ESP32");
    } finally {
      setIsSnoozingAlarm(false);
    }
  };

  const refreshStatus = async () => {
    setRefreshing(true);
    await checkHardwareConnection();
    await checkAlarmStatus();
    setRefreshing(false);
  };

  const sendAlarmToHardware = async (alarm: Alarm) => {
    if (!isHardwareConnected) return false;
    try {
      const url = `${baseURL}/set-alarm?hour=${alarm.hour}&minute=${alarm.minute}`;
      const response = await fetch(url);
      const result = await response.text();
      console.log("Set alarm response:", result);
      return response.ok;
    } catch (error) {
      console.error("Error setting alarm:", error);
      return false;
    }
  };

  const deleteAlarmFromHardware = async (alarm: Alarm) => {
    if (!isHardwareConnected) return;
    try {
      const url = `${baseURL}/delete-alarm?hour=${alarm.hour}&minute=${alarm.minute}`;
      const response = await fetch(url);
      const result = await response.text();
      console.log("Delete alarm response:", result);
    } catch (error) {
      console.error("Error deleting alarm:", error);
    }
  };

  const addAlarm = async () => {
    const hour24 = convertTo24Hour(selectedHour12, selectedAmPm);

    const newAlarm: Alarm = {
      id: editingAlarmId || Date.now().toString(),
      hour: hour24,
      minute: selectedMinute,
      hour12: selectedHour12,
      ampm: selectedAmPm,
    };

    // If editing, replace existing alarm; otherwise append
    if (editingAlarmId) {
      const prev = alarms.find((a) => a.id === editingAlarmId) || null;
      setAlarms(alarms.map((a) => (a.id === editingAlarmId ? newAlarm : a)));

      if (isHardwareConnected) {
        // if time changed, delete previous on hardware then set new one
        try {
          if (
            prev &&
            (prev.hour !== newAlarm.hour || prev.minute !== newAlarm.minute)
          ) {
            await deleteAlarmFromHardware(prev);
          }
          const success = await sendAlarmToHardware(newAlarm);
          if (success) {
            Alert.alert(
              "Success",
              `Alarm updated to ${formatTimeDisplay(selectedHour12, selectedMinute, selectedAmPm)}`,
            );
          } else {
            Alert.alert("Error", "Failed to update alarm on hardware");
          }
        } catch (e) {
          Alert.alert("Error", "Failed to update alarm on hardware");
        }
      } else {
        Alert.alert("Saved", "Alarm updated locally.");
      }
    } else {
      setAlarms([...alarms, newAlarm]);

      if (isHardwareConnected) {
        const success = await sendAlarmToHardware(newAlarm);
        if (success) {
          Alert.alert(
            "Success",
            `Alarm set for ${formatTimeDisplay(selectedHour12, selectedMinute, selectedAmPm)}`,
          );
        } else {
          Alert.alert("Error", "Failed to set alarm on hardware");
        }
      } else {
        Alert.alert(
          "Warning",
          "Hardware not connected. Alarm saved locally only.",
        );
      }
    }

    setEditingAlarmId(null);
    setShowTimeModal(false);
  };

  const deleteAlarm = (id: string) => {
    Alert.alert("Delete", "Remove this alarm?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const alarm = alarms.find((a) => a.id === id);
          setAlarms(alarms.filter((a) => a.id !== id));
          if (alarm && isHardwareConnected) {
            await deleteAlarmFromHardware(alarm);
          }
        },
      },
    ]);
  };

  const syncWithHardware = async () => {
    if (!isHardwareConnected) {
      setShowIpModal(true);
      return;
    }

    let synced = 0;
    for (const alarm of alarms) {
      const success = await sendAlarmToHardware(alarm);
      if (success) synced++;
    }
    Alert.alert("Synced", `${synced} alarm(s) synced with hardware`);
  };

  const connectToHardware = async () => {
    try {
      const response = await fetch(`${baseURL}/status`);
      if (response.ok) {
        setIsHardwareConnected(true);
        setShowIpModal(false);
        Alert.alert("Connected", `Connected to ESP32 at ${esp32Ip}`);
        await checkAlarmStatus();
        for (const alarm of alarms) {
          await sendAlarmToHardware(alarm);
        }
      } else {
        Alert.alert("Error", "Cannot connect to ESP32");
      }
    } catch {
      Alert.alert("Error", "Check IP address and WiFi connection");
    }
  };

  return (
    <ThemedView style={styles.container}>
      <View style={styles.backdropGlowOne} />
      <View style={styles.backdropGlowTwo} />

      <View style={styles.content}>
        <View style={styles.headerCard}>
          <View style={styles.headerCopy}>
            <ThemedText style={styles.kicker}>smart alarm</ThemedText>
            <ThemedText style={styles.title}>Alarm Clock</ThemedText>
          </View>

          <View style={styles.headerButtons}>
            <TouchableOpacity onPress={refreshStatus} style={styles.iconButton}>
              <Ionicons name="refresh-outline" size={20} color="#2F855A" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowIpModal(true)}
              style={styles.iconButton}
            >
              <Ionicons name="settings-outline" size={20} color="#3B4252" />
            </TouchableOpacity>
          </View>
        </View>

        <TouchableOpacity
          onPress={checkHardwareConnection}
          style={styles.statusCard}
        >
          <View
            style={[
              styles.statusDot,
              isHardwareConnected && styles.statusDotOnline,
            ]}
          />
          <View style={styles.statusCopy}>
            <ThemedText style={styles.statusLabel}>connection</ThemedText>
            <ThemedText style={styles.statusText}>
              {isHardwareConnected ? esp32Ip : "offline"}
            </ThemedText>
          </View>
          <Ionicons
            name={isHardwareConnected ? "checkmark-circle" : "alert-circle"}
            size={18}
            color={isHardwareConnected ? "#2F855A" : "#B7791F"}
          />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setShowTimeModal(true)}
        >
          <Ionicons name="add" size={28} color="#fff" />
          <ThemedText style={styles.addButtonText}>add alarm</ThemedText>
        </TouchableOpacity>

        <ScrollView
          style={styles.list}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={refreshStatus} />
          }
        >
          <View style={styles.sectionHeader}>
            <ThemedText style={styles.sectionTitle}>
              scheduled alarms
            </ThemedText>
            <ThemedText style={styles.sectionCount}>{alarms.length}</ThemedText>
          </View>

          {alarms.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIconWrap}>
                <Ionicons name="alarm-outline" size={26} color="#7C8BA1" />
              </View>
              <ThemedText style={styles.emptyText}>no alarms yet</ThemedText>
              <ThemedText style={styles.emptySubtext}>
                Tap the add button to create your first alarm.
              </ThemedText>
            </View>
          ) : (
            alarms.map((alarm) => (
              <TouchableOpacity
                key={alarm.id}
                style={styles.alarmItem}
                onPress={() => openEditModal(alarm)}
              >
                <View style={styles.alarmTimeBlock}>
                  <ThemedText style={styles.alarmTime}>
                    {formatTimeDisplay(alarm.hour12, alarm.minute, alarm.ampm)}
                  </ThemedText>
                  <ThemedText style={styles.alarmMeta}>{alarm.ampm}</ThemedText>
                </View>
                <TouchableOpacity
                  onPress={() => deleteAlarm(alarm.id)}
                  style={styles.deleteButton}
                >
                  <Ionicons name="trash-outline" size={19} color="#8B95A7" />
                </TouchableOpacity>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>

        <TouchableOpacity
          style={[
            styles.syncButton,
            !isHardwareConnected && styles.syncDisabled,
          ]}
          onPress={syncWithHardware}
        >
          <Ionicons name="sync" size={18} color="#fff" />
          <ThemedText style={styles.syncText}>sync with hardware</ThemedText>
        </TouchableOpacity>
      </View>

      {/* Time Picker Modal */}
      <Modal visible={showTimeModal} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleBlock}>
                <ThemedText style={styles.modalEyebrow}>
                  alarm settings
                </ThemedText>
                <ThemedText style={styles.modalTitle}>
                  {editingAlarmId ? "Edit alarm" : "Create alarm"}
                </ThemedText>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setShowTimeModal(false);
                  setEditingAlarmId(null);
                }}
              >
                <Ionicons name="close" size={22} color="#999" />
              </TouchableOpacity>
            </View>

            <ThemedText style={styles.modalHint}>
              Scroll the wheels to set the time, then tap save
            </ThemedText>

            <View style={styles.timePreviewCard}>
              <View style={styles.timePreviewBadge}>
                <Ionicons name="time-outline" size={20} color="#fff" />
              </View>
              <View style={styles.timePreviewCopy}>
                <ThemedText style={styles.timePreviewLabel}>
                  selected time
                </ThemedText>
                <ThemedText style={styles.timePreviewText}>
                  {formatTimeDisplay(
                    selectedHour12,
                    selectedMinute,
                    selectedAmPm,
                  )}
                </ThemedText>
              </View>
            </View>

            <View style={styles.pickerRow}>
              <View style={styles.pickerColWrapper}>
                <ThemedText style={styles.pickerLabel}>hour</ThemedText>
                <View style={styles.pickerContainer}>
                  <View style={styles.pickerRail} />
                  <ScrollView
                    ref={hourScrollRef}
                    showsVerticalScrollIndicator={false}
                    style={styles.pickerScroll}
                    snapToInterval={PICKER_ITEM_HEIGHT}
                    decelerationRate="fast"
                    scrollEventThrottle={16}
                    onMomentumScrollEnd={(event) =>
                      updatePickerSelection(
                        "hour",
                        event.nativeEvent.contentOffset.y,
                      )
                    }
                    contentContainerStyle={{
                      paddingTop: PICKER_PADDING_VERTICAL,
                      paddingBottom: PICKER_PADDING_VERTICAL,
                    }}
                  >
                    {HOURS.map((hour) => (
                      <View
                        key={hour}
                        style={[
                          styles.pickerItem,
                          { height: PICKER_ITEM_HEIGHT },
                          selectedHour12 === hour && styles.pickerItemActive,
                        ]}
                      >
                        <ThemedText
                          style={[
                            styles.pickerText,
                            selectedHour12 === hour && styles.pickerTextActive,
                          ]}
                        >
                          {hour}
                        </ThemedText>
                      </View>
                    ))}
                  </ScrollView>
                  <View style={styles.pickerHighlight} />
                </View>
              </View>

              <View style={styles.pickerColWrapper}>
                <ThemedText style={styles.pickerLabel}>minute</ThemedText>
                <View style={styles.pickerContainer}>
                  <View style={styles.pickerRail} />
                  <ScrollView
                    ref={minuteScrollRef}
                    showsVerticalScrollIndicator={false}
                    style={styles.pickerScroll}
                    snapToInterval={PICKER_ITEM_HEIGHT}
                    decelerationRate="fast"
                    scrollEventThrottle={16}
                    onMomentumScrollEnd={(event) =>
                      updatePickerSelection(
                        "minute",
                        event.nativeEvent.contentOffset.y,
                      )
                    }
                    contentContainerStyle={{
                      paddingTop: PICKER_PADDING_VERTICAL,
                      paddingBottom: PICKER_PADDING_VERTICAL,
                    }}
                  >
                    {MINUTES.map((min) => (
                      <View
                        key={min}
                        style={[
                          styles.pickerItem,
                          { height: PICKER_ITEM_HEIGHT },
                          selectedMinute === min && styles.pickerItemActive,
                        ]}
                      >
                        <ThemedText
                          style={[
                            styles.pickerText,
                            selectedMinute === min && styles.pickerTextActive,
                          ]}
                        >
                          {min.toString().padStart(2, "0")}
                        </ThemedText>
                      </View>
                    ))}
                  </ScrollView>
                  <View style={styles.pickerHighlight} />
                </View>
              </View>

              <View style={styles.pickerColWrapper}>
                <ThemedText style={styles.pickerLabel}>period</ThemedText>
                <View style={styles.pickerContainer}>
                  <View style={styles.pickerRail} />
                  <ScrollView
                    ref={ampmScrollRef}
                    showsVerticalScrollIndicator={false}
                    style={styles.pickerScroll}
                    snapToInterval={PICKER_ITEM_HEIGHT}
                    decelerationRate="fast"
                    scrollEventThrottle={16}
                    onMomentumScrollEnd={(event) =>
                      updatePickerSelection(
                        "period",
                        event.nativeEvent.contentOffset.y,
                      )
                    }
                    contentContainerStyle={{
                      paddingTop: PICKER_PADDING_VERTICAL,
                      paddingBottom: PICKER_PADDING_VERTICAL,
                    }}
                  >
                    {PERIODS.map((period) => (
                      <View
                        key={period}
                        style={[
                          styles.pickerItem,
                          { height: PICKER_ITEM_HEIGHT },
                          selectedAmPm === period && styles.pickerItemActive,
                        ]}
                      >
                        <ThemedText
                          style={[
                            styles.pickerText,
                            selectedAmPm === period && styles.pickerTextActive,
                          ]}
                        >
                          {period}
                        </ThemedText>
                      </View>
                    ))}
                  </ScrollView>
                  <View style={styles.pickerHighlight} />
                </View>
              </View>
            </View>

            <TouchableOpacity style={styles.setButton} onPress={addAlarm}>
              <Ionicons name="alarm-outline" size={18} color="#fff" />
              <ThemedText style={styles.setButtonText}>save alarm</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* IP Modal */}
      <Modal visible={showIpModal} animationType="fade" transparent>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <ThemedText style={styles.modalTitle}>connect</ThemedText>
              <TouchableOpacity onPress={() => setShowIpModal(false)}>
                <Ionicons name="close" size={22} color="#999" />
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              value={esp32Ip}
              onChangeText={setEsp32Ip}
              placeholder="192.168.1.82"
              keyboardType="decimal-pad"
              placeholderTextColor="#ccc"
            />
            <TouchableOpacity
              style={styles.connectButton}
              onPress={connectToHardware}
            >
              <ThemedText style={styles.connectText}>connect</ThemedText>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Alarm Ringing Modal */}
      <Modal visible={isAlarmRinging} animationType="fade" transparent>
        <View style={styles.alarmModalOverlay}>
          <View style={styles.alarmModalCard}>
            <View style={styles.alarmModalIconWrap}>
              <Ionicons name="notifications" size={48} color="#fff" />
            </View>
            <ThemedText style={styles.alarmModalLabel}>
              alarm ringing
            </ThemedText>
            <ThemedText style={styles.alarmModalTime}>
              {ringingAlarm
                ? formatTimeDisplay(
                    ringingAlarm.hour12,
                    ringingAlarm.minute,
                    ringingAlarm.ampm,
                  )
                : "Time not found"}
            </ThemedText>
            
            <View style={styles.alarmModalButtonsContainer}>
              <TouchableOpacity
                style={[
                  styles.alarmModalButton,
                  styles.snoozeButton,
                  isSnoozingAlarm && styles.alarmButtonDisabled,
                ]}
                onPress={() => snoozeAlarm(5)}
                disabled={isSnoozingAlarm || isStoppingAlarm}
              >
                {isSnoozingAlarm ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <>
                    <Ionicons name="time-outline" size={22} color="#fff" />
                    <ThemedText style={styles.alarmModalButtonText}>
                      snooze 5m
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.alarmModalButton,
                  styles.offButton,
                  isStoppingAlarm && styles.alarmButtonDisabled,
                ]}
                onPress={stopAlarm}
                disabled={isStoppingAlarm || isSnoozingAlarm}
              >
                {isStoppingAlarm ? (
                  <ActivityIndicator size="small" color="#D64545" />
                ) : (
                  <>
                    <Ionicons name="stop-circle" size={22} color="#D64545" />
                    <ThemedText style={[styles.alarmModalButtonText, styles.offButtonText]}>
                      turn off
                    </ThemedText>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#F4F7FB",
  },
  backdropGlowOne: {
    position: "absolute",
    top: -110,
    right: -80,
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: "rgba(78, 205, 196, 0.22)",
  },
  backdropGlowTwo: {
    position: "absolute",
    top: 140,
    left: -100,
    width: 240,
    height: 240,
    borderRadius: 120,
    backgroundColor: "rgba(79, 114, 205, 0.12)",
  },
  content: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  headerButtons: {
    flexDirection: "row",
    gap: 10,
    alignItems: "flex-start",
  },
  headerCard: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 14,
    marginTop: 50,
    padding: 18,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.88)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.75)",
    shadowColor: "#0F172A",
    shadowOpacity: 0.08,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 4,
    marginBottom: 14,
  },
  headerCopy: {
    flex: 1,
    paddingRight: 6,
  },
  kicker: {
    fontSize: 11,
    letterSpacing: 1.6,
    textTransform: "uppercase",
    color: "#5C6B7F",
    marginBottom: 6,
  },
  headerButton: {
    padding: 4,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#F6F8FC",
  },
  title: {
    fontSize: 28,
    fontWeight: "700",
    color: "#0F172A",
    textTransform: "lowercase",
    lineHeight: 32,
  },
  subtitle: {
    fontSize: 14,
    lineHeight: 20,
    color: "#627084",
    marginTop: 8,
  },
  statusCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5EBF3",
  },
  statusCopy: {
    flex: 1,
  },
  statusLabel: {
    fontSize: 11,
    color: "#7A8798",
    textTransform: "uppercase",
    letterSpacing: 1.1,
    marginBottom: 2,
  },
  statusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 20,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
    backgroundColor: "#C2CBD7",
  },
  statusDotOnline: {
    backgroundColor: "#2F855A",
  },
  statusText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#0F172A",
  },
  ringingBanner: {
    backgroundColor: "#D64545",
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderRadius: 22,
    marginBottom: 16,
    shadowColor: "#D64545",
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  ringingContent: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  ringingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  ringingIconWrap: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  ringingTextContainer: {
    flex: 1,
  },
  ringingLabel: {
    color: "#fff",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    marginBottom: 2,
    letterSpacing: 1.1,
  },
  ringingTime: {
    color: "#fff",
    fontSize: 18,
    fontWeight: "700",
  },
  stopButton: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    gap: 6,
  },
  stopButtonDisabled: {
    opacity: 0.6,
  },
  stopButtonText: {
    color: "#D64545",
    fontSize: 13,
    fontWeight: "700",
  },
  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "center",
    marginBottom: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 18,
    backgroundColor: "#2F855A",
    shadowColor: "#2F855A",
    shadowOpacity: 0.2,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  addButtonText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textTransform: "lowercase",
  },
  list: {
    flex: 1,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: "#6D7A8C",
  },
  sectionCount: {
    fontSize: 12,
    fontWeight: "700",
    color: "#2F855A",
    backgroundColor: "#E8F7EF",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  alarmItem: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E7ECF2",
    marginBottom: 10,
    shadowColor: "#0F172A",
    shadowOpacity: 0.04,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  alarmTimeBlock: {
    gap: 2,
  },
  alarmTime: {
    fontSize: 18,
    fontWeight: "700",
    color: "#0F172A",
  },
  alarmMeta: {
    fontSize: 12,
    color: "#7C8BA1",
    letterSpacing: 1.1,
  },
  deleteButton: {
    padding: 10,
    borderRadius: 12,
    backgroundColor: "#F4F7FB",
  },
  empty: {
    alignItems: "center",
    paddingTop: 34,
    paddingBottom: 24,
    paddingHorizontal: 24,
  },
  emptyIconWrap: {
    width: 60,
    height: 60,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EAF0F8",
    marginBottom: 14,
  },
  emptyText: {
    color: "#55657A",
    fontSize: 15,
    fontWeight: "700",
    textTransform: "lowercase",
  },
  emptySubtext: {
    color: "#8593A7",
    fontSize: 13,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 19,
  },
  syncButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#0F172A",
    padding: 14,
    borderRadius: 18,
    marginTop: 12,
    marginBottom: 10,
    shadowColor: "#0F172A",
    shadowOpacity: 0.14,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  syncDisabled: {
    backgroundColor: "#CBD5E1",
  },
  syncText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textTransform: "lowercase",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.6)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 18,
  },
  modalCard: {
    backgroundColor: "#F8FBFF",
    borderRadius: 28,
    padding: 20,
    width: "100%",
    maxWidth: 360,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.8)",
    shadowColor: "#0F172A",
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 16 },
    elevation: 8,
  },
  modalHandle: {
    alignSelf: "center",
    width: 54,
    height: 5,
    borderRadius: 999,
    backgroundColor: "#D6DDE7",
    marginBottom: 16,
  },
  modalHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 14,
    gap: 12,
  },
  modalTitleBlock: {
    flex: 1,
  },
  modalEyebrow: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.6,
    fontWeight: "800",
    color: "#2F855A",
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: "#0F172A",
    lineHeight: 26,
  },
  modalHint: {
    fontSize: 13,
    color: "#7A8798",
    marginBottom: 16,
    lineHeight: 18,
    fontWeight: "500",
  },
  timePreviewCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 20,
    backgroundColor: "#11243A",
    marginBottom: 18,
  },
  timePreviewBadge: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#2F855A",
  },
  timePreviewCopy: {
    flex: 1,
  },
  timePreviewLabel: {
    fontSize: 11,
    textTransform: "uppercase",
    letterSpacing: 1.2,
    color: "rgba(255,255,255,0.7)",
    marginBottom: 2,
    fontWeight: "700",
  },
  timePreviewText: {
    fontSize: 20,
    fontWeight: "800",
    color: "#FFFFFF",
  },
  pickerRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
    marginBottom: 18,
    alignItems: "stretch",
  },
  pickerColWrapper: {
    alignItems: "center",
    flex: 1,
  },
  pickerCol: {
    alignItems: "center",
    flex: 1,
  },
  pickerContainer: {
    height: PICKER_VISIBLE_HEIGHT,
    position: "relative",
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#F8FBFF",
    borderRadius: 24,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E6ECF3",
    shadowColor: "#0F172A",
    shadowOpacity: 0.06,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 1,
  },
  pickerRail: {
    position: "absolute",
    top: "50%",
    marginTop: -(PICKER_ITEM_HEIGHT / 2),
    left: 10,
    right: 10,
    height: PICKER_ITEM_HEIGHT,
    borderRadius: 16,
    backgroundColor: "rgba(47, 133, 90, 0.08)",
    borderWidth: 1,
    borderColor: "rgba(47, 133, 90, 0.18)",
  },
  pickerLabel: {
    fontSize: 11,
    color: "#6B778A",
    marginBottom: 10,
    textTransform: "uppercase",
    letterSpacing: 1.1,
    fontWeight: "700",
  },
  pickerScroll: {
    height: PICKER_VISIBLE_HEIGHT,
    width: "100%",
  },
  pickerHighlight: {
    position: "absolute",
    height: PICKER_ITEM_HEIGHT,
    borderTopWidth: 1.5,
    borderBottomWidth: 1.5,
    borderColor: "#2F855A",
    width: "100%",
    pointerEvents: "none",
    top: "50%",
    marginTop: -(PICKER_ITEM_HEIGHT / 2),
    backgroundColor: "rgba(47, 133, 90, 0.06)",
    borderRadius: 10,
  },
  pickerItem: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  pickerItemActive: {
    backgroundColor: "rgba(47, 133, 90, 0.08)",
  },
  pickerSelected: {
    backgroundColor: "#2F855A",
  },
  pickerText: {
    fontSize: 18,
    color: "#8D9AAE",
    fontWeight: "600",
  },
  pickerTextActive: {
    fontSize: 20,
    color: "#2F855A",
    fontWeight: "800",
  },
  pickerTextSelected: {
    color: "#fff",
    fontWeight: "700",
  },
  ampmContainer: {
    flexDirection: "row",
    gap: 8,
    width: "100%",
  },
  ampmItem: {
    flex: 1,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 16,
    alignItems: "center",
    backgroundColor: "#F4F7FB",
    borderWidth: 1.5,
    borderColor: "#E5EBF3",
  },
  ampmItemActive: {
    backgroundColor: "#2F855A",
    borderColor: "#2F855A",
  },
  ampmText: {
    fontSize: 14,
    fontWeight: "600",
    color: "#7A8798",
  },
  ampmTextActive: {
    color: "#fff",
    fontWeight: "700",
  },
  setButton: {
    backgroundColor: "#2F855A",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
    shadowColor: "#2F855A",
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  setButtonText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textTransform: "lowercase",
  },
  input: {
    borderWidth: 1,
    borderColor: "#DCE3EC",
    backgroundColor: "#F8FAFC",
    borderRadius: 16,
    padding: 14,
    fontSize: 16,
    marginBottom: 18,
    color: "#0F172A",
  },
  connectButton: {
    backgroundColor: "#0F172A",
    padding: 14,
    borderRadius: 16,
    alignItems: "center",
  },
  connectText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textTransform: "lowercase",
  },
  alarmModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.8)",
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 18,
  },
  alarmModalCard: {
    backgroundColor: "#D64545",
    borderRadius: 32,
    padding: 32,
    width: "100%",
    maxWidth: 320,
    alignItems: "center",
    shadowColor: "#D64545",
    shadowOpacity: 0.3,
    shadowRadius: 32,
    shadowOffset: { width: 0, height: 20 },
    elevation: 12,
  },
  alarmModalIconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.22)",
    marginBottom: 24,
  },
  alarmModalLabel: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.4,
    marginBottom: 10,
  },
  alarmModalTime: {
    color: "#fff",
    fontSize: 42,
    fontWeight: "800",
    marginBottom: 32,
    letterSpacing: -0.5,
  },
  alarmModalButtonsContainer: {
    width: "100%",
    gap: 12,
  },
  alarmModalButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 18,
  },
  snoozeButton: {
    backgroundColor: "rgba(255, 255, 255, 0.18)",
    borderWidth: 2,
    borderColor: "rgba(255, 255, 255, 0.3)",
  },
  offButton: {
    backgroundColor: "#FFFFFF",
  },
  alarmButtonDisabled: {
    opacity: 0.6,
  },
  alarmModalButtonText: {
    fontSize: 15,
    fontWeight: "700",
    textTransform: "lowercase",
    color: "#fff",
  },
  offButtonText: {
    color: "#D64545",
  },
});

