# Use Open Firenet in Homey

## Pairing and settings

1. Add **Open Firenet stove** in Homey. Enter the bridge IP address or a hostname that Homey can resolve. Pairing is manual. The app verifies the Open Firenet product label and a valid MAC address and prevents a second stove device for the same bridge.
2. On a supported installation, add **MultiAir fan** and select only the positions actually installed on that stove. Assign each fan to the Homey zone where it delivers heat. For an installed fan on a model outside the eligibility list, the stove setting **MultiAir installed on another model** enables fan selection on supported profiles.
3. Change **Polling interval (ms)** on the stove if needed. The provisional default is 2,000 ms; the settings range is 1,000–60,000 ms. Fans share the stove's polling and command queue. Repeat pairing for each bridge. Each bridge is monitored independently.
4. After an address change, open **Repair** on the existing stove device and enter the new address. Repair requires the same MAC, preserving the device and its Flows. A different physical bridge has a different identity and must be paired separately.

## Stove and fan controls

- **Power** represents the requested on/off setting. Read **Stove state** and **Combustion** to observe ignition, heating and burn-off. A bridge acknowledgement or setting readback can precede physical execution.
- **Room temperature** is a sensor reading. **Target temperature** is the requested setpoint. The core control accepts 14–28 °C in whole degrees. Select **Manual**, **Auto** or **Comfort** where supported. Heating power is a setting of 30–100% in five-point steps. Actual heating power is a reported reading.
- On a fan device, use power separately from regulation. Choose **Auto** or manual level **1–5** with the picker. The corresponding Flow speed values are 20%, 40%, 60%, 80% and 100%. Convection trim is separate.
- Homey Insights records eligible measurements as the bridge reports them, including temperatures, heating power, pellet use, operating hours, service countdown and fan readings. The available diagnostics depend on the hardware and firmware. Unknown or stale readings are unavailable.
- The device and Flow cards can still show controls whose write support depends on the active profile. Commands check compatibility, connection and readiness. See the [compatibility matrix](COMPATIBILITY.md).

### Bridge password

On an existing stove, open **Advanced settings**, enter the **Open Firenet password**, and save. Check that the stove and MultiAir devices reconnect. Repeat after rotating the bridge password. Clear the field after disabling protection on the bridge. Pairing still accepts the password, and **Repair** remains an alternative where the client offers it.

Homey masks the password visually. The public SDK documentation gives no guarantee about encryption at rest or exclusion from authorized APIs, backups or diagnostics. Use a trusted LAN because HTTP Digest does not encrypt the connection. [Homey device settings](https://apps.developer.homey.app/the-basics/devices/settings)

## Flow and Advanced Flow examples

### Diagnostic notifications

- Choose **The stove reports an error**, then add a notification action. Include **Error code**, **Error subcode** when present, and **Error message** for recognized faults. Use the error-cleared option on the existing stove event card for recovery.
- Choose **The stove reports a specific error** and search for **Ignition failed** or type a numerical code and select **Exact error code**. Named faults match their bit in a combined error mask. Exact codes match the complete mask.
- Choose the pellet hopper lid opening option on the stove event card for a refill reminder. Use its closing option or the open/closed conditions as needed.
- Choose **The stove reports it is out of pellets** for a notification about the reported fault. **The out-of-pellets fault is active** can guard a separate Flow. The bridge does not measure remaining pellets for these cards.
- Choose **The stove reports a new warning** for a new warning flag. Add **Warning code** and **Warning description** to the notification.

Raw codes are retained for unknown faults. Description tokens can be empty. Startup, gaps in observations and reconnection establish a new baseline. Diagnostic conditions report unavailability when an observation cannot confirm the answer. Notifications complement the stove’s built-in safety systems. Follow the manufacturer’s instructions for fault handling.

| Goal                       | Example                                                                                                                                                                    |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adjust a setpoint          | Add Homey's native **Set the temperature** action for the stove device and enter **21 °C**.                                                                                |
| Change the regulation mode | Add **Set operating mode**, then choose **Comfort**.                                                                                                                       |
| Set a weekly heating slot  | Use **Set heating slot** with **Weekdays**, **Slot 1**, **06:30** and **08:00**. Use **Set schedule activation** with **Enabled** if you also intend to enable scheduling. |
| Observe a stove transition | Use **Stove enters a state**, choose **Heating**, and send a Homey notification.                                                                                           |
| Observe link loss          | Use **Stove event** with **Bridge unreachable** for HTTP reachability or **Stove disconnected** for the bridge-to-stove link, then send a Homey notification.              |
| Adjust a fan               | Select the installed fan with **Set MultiAir speed**, then enter **60%** for manual level 3. Use **Set MultiAir mode** with **Automatic** to return to Auto.               |

Use **Clear heating slot** to clear the selected day or group and slot while leaving activation unchanged. Slot 2 is valid only on supported two-slot profiles. Use `HH:mm`, with `24:00` allowed only as an end. Advanced Flow can supply time text from Logic or previous cards. Split an overnight range across days and avoid overlap. The app serializes its own schedule changes and checks readback, but bridge firmware provides no atomic protection against concurrent external edits. Avoid editing the same day simultaneously from Homey, the stove or the bridge web interface.

Follow the stove manufacturer's operating and safety instructions. Homey automation does not replace the stove's built-in protections or supervision requirements.

## Troubleshooting

| Symptom                                       | Check                                                                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bridge cannot be found or paired              | Verify the current IP or hostname and HTTP access **from Homey**, including network segmentation, container networking and local DNS. Verify that the address serves Open Firenet and that the bridge reports a valid identity. |
| Bridge refuses a Host or Origin               | Check the bridge's **Access** settings. Try the bridge IP instead of a refused hostname. A refusal is distinct from a network timeout.                                                                                          |
| Bridge reachable, stove disconnected          | Check the bridge-to-stove connection and allow the bridge time to link and synchronize. Use manufacturer instructions for physical checks.                                                                                      |
| Monitoring works but a command is unsupported | Check the exact bridge release, mainboard profile and feature in the [compatibility matrix](COMPATIBILITY.md). Compatible state can remain readable on an unverified write profile.                                             |
| Sensor value unavailable                      | Check link and freshness, then whether that sensor is fitted and reported. A disconnected or missing room sensor produces no live temperature.                                                                                  |
| Command refused or unconfirmed                | A refusal may indicate a readiness or profile restriction. If an outcome is unconfirmed, inspect the current settings and physical stove before attempting another write. Ambiguous writes are not replayed automatically.      |
| No MultiAir choices                           | Pair the stove first and check that its link is fresh, the profile supports MultiAir and the model is eligible or the override is enabled for fitted hardware.                                                                  |
| Schedule rejected                             | Check the day, slot count, strict time format, end-after-start rule and overlap with other slots. Confirm the result on the stove or bridge after an unconfirmed or partially reported update.                                  |
| Bridge IP changed                             | Use **Repair** with the verified new address. A DHCP reservation can help keep it stable.                                                                                                                                       |

Firmware 6.0.0 offers an optional bridge web password through HTTP Digest. HTTP Digest does not encrypt the connection. A MAC match checks identity continuity and does not authenticate the responder. Use a trusted local network and keep the bridge off the public Internet.
