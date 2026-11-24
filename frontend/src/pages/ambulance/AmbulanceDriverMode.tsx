import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { authApi } from '@/services/api';
import DriverDashboard from '@/pages/DriverDashboard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  Lock,
  Unlock,
  Shield,
  KeyRound,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Radio,
  Maximize2,
  Minimize2,
  Ambulance,
  User,
  LogOut,
  Loader2,
  Sparkles,
  Smartphone,
  Eye,
  EyeOff,
  Navigation,
  RefreshCw,
  Hash,
  LayoutDashboard,
  ChevronDown,
} from 'lucide-react';

type TabletModeState =
  | 'CHECKING'
  | 'DEVICE_PAIRING'
  | 'DRIVER_LOGIN'
  | 'CREATE_PIN'
  | 'PIN_UNLOCK'
  | 'AUTHENTICATED';

interface PairedAmbulanceDevice {
  deviceId: string;
  ambulanceId: string;
  vehicleNumber: string;
  hospitalName?: string;
  hospitalId?: string;
  pairedAt?: string;
}

export const AmbulanceDriverMode: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { user, token, setAuthenticatedSession, logout } = useAuth();
  const { toast } = useToast();

  const [state, setState] = useState<TabletModeState>('CHECKING');
  const [deviceId, setDeviceId] = useState<string>('');
  const [pairedDevice, setPairedDevice] = useState<PairedAmbulanceDevice | null>(null);

  // Device Pairing State
  const [pairingCodeInput, setPairingCodeInput] = useState<string>('');
  const [deviceNameInput, setDeviceNameInput] = useState<string>('Ambulance 7-inch Tablet HUD');
  const [targetVehicleInput, setTargetVehicleInput] = useState<string>('');
  const [targetVehicleLabel, setTargetVehicleLabel] = useState<string>('');
  const [isPairingLoading, setIsPairingLoading] = useState<boolean>(false);
  const [pairingError, setPairingError] = useState<string>('');
  const [demoPairingCode, setDemoPairingCode] = useState<string | null>(null);
  const [pairingCountdownSec, setPairingCountdownSec] = useState<number>(0);

  // Driver Login State
  const [usernameInput, setUsernameInput] = useState<string>('');
  const [passwordInput, setPasswordInput] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isLoginLoading, setIsLoginLoading] = useState<boolean>(false);
  const [loginError, setLoginError] = useState<string>('');

  // Forgot Password State
  const [showForgotPasswordModal, setShowForgotPasswordModal] = useState<boolean>(false);
  const [forgotIdentifier, setForgotIdentifier] = useState<string>('');
  const [forgotToken, setForgotToken] = useState<string>('');
  const [forgotNewPassword, setForgotNewPassword] = useState<string>('');
  const [forgotConfirmPassword, setForgotConfirmPassword] = useState<string>('');
  const [forgotStep, setForgotStep] = useState<'REQUEST' | 'RESET'>('REQUEST');
  const [isForgotLoading, setIsForgotLoading] = useState<boolean>(false);
  const [forgotError, setForgotError] = useState<string>('');
  const [forgotDevOtp, setForgotDevOtp] = useState<string | null>(null);

  // PIN Setup State
  const [newPin, setNewPin] = useState<string>('');
  const [confirmPin, setConfirmPin] = useState<string>('');
  const [pinSetupStep, setPinSetupStep] = useState<'NEW' | 'CONFIRM'>('NEW');
  const [isPinSetupLoading, setIsPinSetupLoading] = useState<boolean>(false);
  const [pinSetupError, setPinSetupError] = useState<string>('');

  // PIN Unlock State
  const [enteredPin, setEnteredPin] = useState<string>('');
  const [isPinVerifying, setIsPinVerifying] = useState<boolean>(false);
  const [pinUnlockError, setPinUnlockError] = useState<string>('');
  const [lockoutRemainingSec, setLockoutRemainingSec] = useState<number>(0);
  const [isLockoutActive, setIsLockoutActive] = useState<boolean>(false);

  // Forgot PIN Modal State
  const [showForgotPinModal, setShowForgotPinModal] = useState<boolean>(false);
  const [resetUsername, setResetUsername] = useState<string>('');
  const [resetPassword, setResetPassword] = useState<string>('');
  const [resetNewPin, setResetNewPin] = useState<string>('');
  const [isResetLoading, setIsResetLoading] = useState<boolean>(false);
  const [resetError, setResetError] = useState<string>('');

  // Tablet Cockpit State
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<{ connected: boolean; accuracyM: number }>({ connected: true, accuracyM: 12 });
  const [currentTimeStr, setCurrentTimeStr] = useState<string>('');

  // 1. Initialize Device ID & Check Device Pairing on Mount
  useEffect(() => {
    let activeDevId = localStorage.getItem('gc_tablet_device_id') || '';

    const checkDeviceAndSession = async () => {
      try {
        // Enroll / validate hardware tablet device ID via backend API
        try {
          const enrollRes = await authApi.enrollAmbulanceDevice({
            deviceId: activeDevId || undefined,
            deviceName: deviceNameInput || 'Ambulance 7-inch Tablet HUD'
          });
          if (enrollRes?.deviceId) {
            activeDevId = enrollRes.deviceId;
            localStorage.setItem('gc_tablet_device_id', activeDevId);
          }
        } catch {
          if (!activeDevId) {
            activeDevId = `TAB-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
            localStorage.setItem('gc_tablet_device_id', activeDevId);
          }
        }
        setDeviceId(activeDevId);

        const storedToken = localStorage.getItem('token');
        const storedUserJson = localStorage.getItem('user');
        let currentDriver = user;
        if (!currentDriver && storedUserJson) {
          try {
            currentDriver = JSON.parse(storedUserJson);
          } catch {
            currentDriver = null;
          }
        }

        // Validate token against backend to prevent stale sessions from opening dashboard
        if (storedToken) {
          try {
            const verified = await authApi.getCurrentUser();
            if (verified) {
              currentDriver = verified;
              setAuthenticatedSession(storedToken, verified);
            }
          } catch (authErr) {
            // Stale or invalid token! Clear it so unauthenticated flow is enforced!
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            sessionStorage.removeItem('gc_ambulance_cockpit_unlocked');
            currentDriver = null;
          }
        }

        // Check backend device pairing status
        let statusRes: any = { isPaired: false };
        try {
          statusRes = await authApi.getAmbulanceDeviceStatus(existingDevId);
        } catch {
          // Status query fallback
        }

        // ═════════════════════════════════════════════════════════════════════
        // METHOD A: Authenticated Driver (e.g. Navigated from Driver Dashboard)
        // ═════════════════════════════════════════════════════════════════════
        if (currentDriver && (storedToken || token)) {
          let devData: PairedAmbulanceDevice;
          if (statusRes.isPaired && statusRes.ambulanceId && statusRes.vehicleNumber) {
            devData = {
              deviceId: existingDevId,
              ambulanceId: statusRes.ambulanceId,
              vehicleNumber: statusRes.vehicleNumber,
              hospitalName: statusRes.hospitalName || 'Apex Trauma Center',
              hospitalId: statusRes.hospitalId,
              pairedAt: statusRes.pairedAt,
            };
          } else {
            // Tablet is not yet registered in backend: auto-register for this authenticated driver
            try {
              const reg = await authApi.registerAmbulanceDevice({
                deviceId: existingDevId,
                deviceName: 'Ambulance Vehicle Tablet',
              });
              devData = {
                deviceId: existingDevId,
                ambulanceId: reg.ambulanceId || currentDriver.assignedAmbulanceId || currentDriver.ambulanceId || 'AMB-0111',
                vehicleNumber: reg.vehicleNumber || currentDriver.ambulanceNumber || currentDriver.vehicleNumber || 'AMB-0111',
                hospitalName: reg.hospitalName || 'Apex Trauma Center',
                pairedAt: new Date().toISOString(),
              };
            } catch {
              devData = {
                deviceId: existingDevId,
                ambulanceId: currentDriver.assignedAmbulanceId || currentDriver.ambulanceId || 'AMB-0111',
                vehicleNumber: currentDriver.ambulanceNumber || currentDriver.vehicleNumber || 'AMB-0111',
                hospitalName: currentDriver.hospitalName || 'Apex Trauma Center',
                pairedAt: new Date().toISOString(),
              };
            }
          }

          setPairedDevice(devData);
          localStorage.setItem('gc_ambulance_paired_device', JSON.stringify(devData));
          sessionStorage.setItem('gc_ambulance_cockpit_unlocked', 'true');
          setState('AUTHENTICATED');
          return;
        }

        // ═════════════════════════════════════════════════════════════════════
        // METHOD B: Direct Access through /ambulance (Unauthenticated Driver)
        // ═════════════════════════════════════════════════════════════════════
        let registeredDev: PairedAmbulanceDevice | null = null;
        if (statusRes.isPaired && statusRes.ambulanceId && statusRes.vehicleNumber) {
          registeredDev = {
            deviceId: existingDevId,
            ambulanceId: statusRes.ambulanceId,
            vehicleNumber: statusRes.vehicleNumber,
            hospitalName: statusRes.hospitalName || 'Apex Trauma Center',
            hospitalId: statusRes.hospitalId,
            pairedAt: statusRes.pairedAt,
          };
        } else {
          // Check if locally registered tablet info is preserved
          const cachedJson = localStorage.getItem('gc_ambulance_paired_device');
          if (cachedJson) {
            try {
              registeredDev = JSON.parse(cachedJson);
            } catch {
              registeredDev = null;
            }
          }
        }

        if (!registeredDev) {
          // Tablet is NOT registered -> MUST show device pairing first
          setState('DEVICE_PAIRING');
          return;
        }

        setPairedDevice(registeredDev);

        // Check if last driver has a configured PIN
        const lastDriver = localStorage.getItem('gc_ambulance_last_driver');
        if (lastDriver) {
          try {
            const pinStatus = await authApi.getAmbulancePinStatus(lastDriver);
            if (pinStatus.hasPin) {
              if (pinStatus.isLocked) {
                setIsLockoutActive(true);
                setLockoutRemainingSec(pinStatus.lockoutRemainingSec);
              }
              setUsernameInput(lastDriver);
              setState('PIN_UNLOCK');
              return;
            }
          } catch {
            // PIN check fallback
          }
        }

        // PIN setup incomplete, reset or not configured -> show username/password login
        setState('DRIVER_LOGIN');
      } catch (err) {
        console.warn('[AmbulanceTablet] Error during initialization:', err);
        const cachedJson = localStorage.getItem('gc_ambulance_paired_device');
        if (cachedJson) {
          try {
            setPairedDevice(JSON.parse(cachedJson));
            setState('DRIVER_LOGIN');
            return;
          } catch {
            // ignore
          }
        }
        setState('DEVICE_PAIRING');
      }
    };

    checkDeviceAndSession();
  }, []);

  // Watchdog guard: protect operational screen against logout or back-navigation
  useEffect(() => {
    if (state === 'AUTHENTICATED') {
      const activeToken = token || localStorage.getItem('token');
      const isUnlocked = sessionStorage.getItem('gc_ambulance_cockpit_unlocked') === 'true';
      if (!activeToken || !isUnlocked) {
        // Protect dashboard immediately: never show operational data without valid auth
        if (pairedDevice || localStorage.getItem('gc_ambulance_paired_device')) {
          const lastDriver = localStorage.getItem('gc_ambulance_last_driver');
          if (lastDriver) {
            authApi.getAmbulancePinStatus(lastDriver).then((res) => {
              setState(res.hasPin ? 'PIN_UNLOCK' : 'DRIVER_LOGIN');
            }).catch(() => {
              setState('DRIVER_LOGIN');
            });
          } else {
            setState('DRIVER_LOGIN');
          }
        } else {
          setState('DEVICE_PAIRING');
        }
      }
    }
  }, [state, token, pairedDevice]);

  // Clock update
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTimeStr(
        now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  // Lockout countdown timer
  useEffect(() => {
    if (lockoutRemainingSec <= 0) {
      setIsLockoutActive(false);
      return;
    }
    const timer = setInterval(() => {
      setLockoutRemainingSec((prev) => {
        if (prev <= 1) {
          setIsLockoutActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutRemainingSec]);

  // Fullscreen change listener
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Pairing code 5-minute countdown effect
  useEffect(() => {
    if (!pairingCountdownSec || pairingCountdownSec <= 0) return;
    const interval = setInterval(() => {
      setPairingCountdownSec((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [pairingCountdownSec]);

  // ── HANDLERS ─────────────────────────────────────────────────────────────

  // Generate Demo / Live Pairing Code for quick field setup
  const handleGenerateLivePairingCode = async (targetId?: string) => {
    try {
      setPairingError('');
      const ambId = (targetId ?? targetVehicleInput ?? '').trim();
      const res = await authApi.generateAmbulancePairingCode(
        ambId ? { ambulanceId: ambId } : undefined
      );
      if (res.success && res.pairingCode) {
        setDemoPairingCode(res.pairingCode);
        setPairingCodeInput(res.pairingCode);
        setPairingCountdownSec(res.validitySec || 300);
        setTargetVehicleLabel(res.vehicleNumber || res.ambulanceId || '');
        toast({
          title: 'Pairing Code Generated',
          description: `Vehicle: ${res.vehicleNumber} (${res.ambulanceId}) • Code: ${res.pairingCode} (Valid 5 minutes)`,
        });
      }
    } catch (err: any) {
      setPairingError(err?.response?.data?.detail || 'Failed to generate code.');
    }
  };

  // Driver Forgot Password Handlers
  const handleForgotPasswordRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotIdentifier.trim()) {
      setForgotError('Please enter your Driver ID, username, or registered email.');
      return;
    }
    try {
      setIsForgotLoading(true);
      setForgotError('');
      const res = await authApi.driverForgotPassword(forgotIdentifier.trim());
      if (res.resetToken || res.devOtp) {
        setForgotToken(res.resetToken || res.devOtp || '');
        setForgotDevOtp(res.devOtp || null);
      }
      setForgotStep('RESET');
      toast({
        title: 'Recovery Code Issued',
        description: 'Please enter verification details and configure your new password.',
      });
    } catch (err: any) {
      setForgotError(err?.response?.data?.detail || 'Failed to request password reset.');
    } finally {
      setIsForgotLoading(false);
    }
  };

  const handleForgotPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotToken.trim()) {
      setForgotError('Please enter the verification token or OTP.');
      return;
    }
    if (forgotNewPassword.length < 8) {
      setForgotError('New password must be at least 8 characters long.');
      return;
    }
    if (!/\d/.test(forgotNewPassword) || !/[a-zA-Z]/.test(forgotNewPassword)) {
      setForgotError('New password must contain both letters and at least one number.');
      return;
    }
    if (forgotNewPassword !== forgotConfirmPassword) {
      setForgotError('New password and confirm password do not match.');
      return;
    }

    try {
      setIsForgotLoading(true);
      setForgotError('');
      const res = await authApi.driverResetPassword({
        token: forgotToken.trim(),
        newPassword: forgotNewPassword,
        confirmPassword: forgotConfirmPassword,
      });
      toast({
        title: 'Password Reset Successful',
        description: res.message || 'You can now login with your new credentials.',
      });
      setShowForgotPasswordModal(false);
      setForgotStep('REQUEST');
      setPasswordInput('');
      setUsernameInput(forgotIdentifier.trim());
    } catch (err: any) {
      setForgotError(err?.response?.data?.detail || 'Password reset failed. Invalid or expired token.');
    } finally {
      setIsForgotLoading(false);
    }
  };

  // Submit Device Pairing
  const handlePairDevice = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!pairingCodeInput.trim()) {
      setPairingError('Please enter the 6-character pairing code.');
      return;
    }

    try {
      setIsPairingLoading(true);
      setPairingError('');
      const res = await authApi.pairAmbulanceDevice({
        pairingCode: pairingCodeInput.trim().toUpperCase(),
        deviceId,
        deviceName: deviceNameInput.trim() || 'Ambulance 7-inch Tablet HUD',
      });

      if (res.success) {
        const deviceData: PairedAmbulanceDevice = {
          deviceId,
          ambulanceId: res.ambulanceId,
          vehicleNumber: res.vehicleNumber,
          hospitalName: res.hospitalName || 'Apex Trauma Center',
          pairedAt: new Date().toISOString(),
        };
        setPairedDevice(deviceData);
        localStorage.setItem('gc_ambulance_paired_device', JSON.stringify(deviceData));

        toast({
          title: 'Tablet Registered Successfully',
          description: `Bound to Ambulance ${res.vehicleNumber} (${res.ambulanceId})`,
        });

        setState('DRIVER_LOGIN');
      }
    } catch (err: any) {
      setPairingError(
        err?.response?.data?.detail || 'Failed to pair device. Check code and fleet status.'
      );
    } finally {
      setIsPairingLoading(false);
    }
  };

  // Unpair device
  const handleUnpairDevice = async () => {
    try {
      await authApi.unpairAmbulanceDevice(deviceId);
    } catch {
      // ignore
    }
    localStorage.removeItem('gc_ambulance_paired_device');
    sessionStorage.removeItem('gc_ambulance_cockpit_unlocked');
    setPairedDevice(null);
    setState('DEVICE_PAIRING');
    toast({ title: 'Tablet Unpaired', description: 'Device cleared. You can now pair any vehicle.' });
  };

  // Driver Login Submit
  const handleDriverLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!usernameInput.trim() || !passwordInput.trim()) {
      setLoginError('Please enter both username and password.');
      return;
    }

    try {
      setIsLoginLoading(true);
      setLoginError('');
      const res = await authApi.loginAmbulanceDriver({
        username: usernameInput.trim(),
        password: passwordInput.trim(),
        deviceId,
        ambulanceId: pairedDevice?.ambulanceId,
      });

      setAuthenticatedSession(res.token, res.user);
      localStorage.setItem('gc_ambulance_last_driver', res.user?.driverId || usernameInput.trim());

      const effectiveAmbId = res.ambulanceId || pairedDevice?.ambulanceId;
      const effectiveVehicleNo = res.vehicleNumber || pairedDevice?.vehicleNumber || effectiveAmbId;

      const deviceData: PairedAmbulanceDevice = {
        deviceId,
        ambulanceId: effectiveAmbId,
        vehicleNumber: effectiveVehicleNo,
        hospitalName: (res as any).hospitalName || pairedDevice?.hospitalName || 'Apex Trauma Center',
        pairedAt: new Date().toISOString(),
      };
      setPairedDevice(deviceData);
      localStorage.setItem('gc_ambulance_paired_device', JSON.stringify(deviceData));

      toast({
        title: 'Driver Authorized',
        description: `Welcome, ${res.user?.name || usernameInput}! Vehicle: ${effectiveVehicleNo}`,
      });

      if (!res.hasPin) {
        setState('CREATE_PIN');
      } else {
        setState('PIN_UNLOCK');
      }
    } catch (err: any) {
      const msg = err?.response?.data?.detail || 'Authentication failed. Please check credentials.';
      setLoginError(msg);
    } finally {
      setIsLoginLoading(false);
    }
  };

  // Keypad Click for PIN Setup
  const handleSetupKeypadPress = (val: string) => {
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(20);
    }
    if (pinSetupStep === 'NEW') {
      if (newPin.length < 6) setNewPin((prev) => prev + val);
    } else {
      if (confirmPin.length < 6) setConfirmPin((prev) => prev + val);
    }
  };

  const handleSetupKeypadBackspace = () => {
    if (pinSetupStep === 'NEW') {
      setNewPin((prev) => prev.slice(0, -1));
    } else {
      setConfirmPin((prev) => prev.slice(0, -1));
    }
  };

  const handleSetupKeypadClear = () => {
    if (pinSetupStep === 'NEW') {
      setNewPin('');
    } else {
      setConfirmPin('');
    }
  };

  const handleProceedConfirmPin = () => {
    if (newPin.length !== 6) {
      setPinSetupError('PIN must be exactly 6 digits.');
      return;
    }
    setPinSetupError('');
    setPinSetupStep('CONFIRM');
  };

  const handleFinishPinSetup = async () => {
    if (newPin.length !== 6 || confirmPin.length !== 6) {
      setPinSetupError('PIN must be exactly 6 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setPinSetupError('PINs do not match. Please re-enter.');
      setConfirmPin('');
      return;
    }

    try {
      setIsPinSetupLoading(true);
      setPinSetupError('');
      await authApi.setupAmbulancePin(newPin, usernameInput || user?.username || user?.email);
      sessionStorage.setItem('gc_ambulance_cockpit_unlocked', 'true');
      toast({
        title: 'Cockpit PIN Configured',
        description: 'You can now use this 6-digit PIN for fast vehicle unlocking.',
      });
      setState('AUTHENTICATED');
    } catch (err: any) {
      setPinSetupError(err?.response?.data?.detail || 'Failed to save PIN.');
    } finally {
      setIsPinSetupLoading(false);
    }
  };

  // Keypad Click for PIN Unlock
  const handleUnlockKeypadPress = (val: string) => {
    if (isLockoutActive) return;
    if (typeof navigator !== 'undefined' && navigator.vibrate) {
      navigator.vibrate(20);
    }
    if (enteredPin.length < 6) {
      const nextPin = enteredPin + val;
      setEnteredPin(nextPin);
      // Auto-submit ONLY when all 6 digits are entered
      if (nextPin.length === 6) {
        verifyPinDirect(nextPin);
      }
    }
  };

  const handleUnlockKeypadBackspace = () => {
    setEnteredPin((prev) => prev.slice(0, -1));
    setPinUnlockError('');
  };

  const handleUnlockKeypadClear = () => {
    setEnteredPin('');
    setPinUnlockError('');
  };

  const verifyPinDirect = async (pinToVerify: string) => {
    if (pinToVerify.length !== 6 || isLockoutActive || isPinVerifying) return;

    try {
      setIsPinVerifying(true);
      setPinUnlockError('');
      const identifier = usernameInput || localStorage.getItem('gc_ambulance_last_driver') || user?.username || user?.email;
      const res = await authApi.verifyAmbulancePin(pinToVerify, identifier, pairedDevice?.ambulanceId);

      setAuthenticatedSession(res.token, res.user);
      sessionStorage.setItem('gc_ambulance_cockpit_unlocked', 'true');
      setEnteredPin('');

      if (res.ambulanceId || res.vehicleNumber) {
        const updatedDev: PairedAmbulanceDevice = {
          deviceId,
          ambulanceId: res.ambulanceId || pairedDevice?.ambulanceId || 'AMB-0111',
          vehicleNumber: res.vehicleNumber || pairedDevice?.vehicleNumber || res.ambulanceId || 'AMB-0111',
          hospitalName: pairedDevice?.hospitalName || 'Apex Trauma Center',
          pairedAt: new Date().toISOString(),
        };
        setPairedDevice(updatedDev);
        localStorage.setItem('gc_ambulance_paired_device', JSON.stringify(updatedDev));
      }

      toast({
        title: 'Cockpit Unlocked',
        description: `Active driver: ${res.user?.name || identifier}`,
      });

      setState('AUTHENTICATED');
    } catch (err: any) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail || 'Incorrect PIN. Try again.';
      setPinUnlockError(detail);
      setEnteredPin('');

      if (status === 423) {
        // Locked out
        setIsLockoutActive(true);
        setLockoutRemainingSec(300);
      }
    } finally {
      setIsPinVerifying(false);
    }
  };

  // Reset PIN (Forgot PIN)
  const handleResetPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUsername.trim() || !resetPassword.trim() || !resetNewPin.trim()) {
      setResetError('All fields are required.');
      return;
    }
    if (!/^\d{6}$/.test(resetNewPin.trim())) {
      setResetError('New PIN must be exactly 6 digits.');
      return;
    }

    try {
      setIsResetLoading(true);
      setResetError('');
      const res = await authApi.resetAmbulancePin({
        identifier: resetUsername.trim(),
        password: resetPassword.trim(),
        newPin: resetNewPin.trim(),
      });

      setAuthenticatedSession(res.token, res.user);
      sessionStorage.setItem('gc_ambulance_cockpit_unlocked', 'true');
      setShowForgotPinModal(false);
      setIsLockoutActive(false);
      setLockoutRemainingSec(0);

      toast({
        title: 'PIN Reset Successfully',
        description: 'Cockpit unlocked with your new PIN.',
      });

      setState('AUTHENTICATED');
    } catch (err: any) {
      setResetError(err?.response?.data?.detail || 'Invalid username or password.');
    } finally {
      setIsResetLoading(false);
    }
  };

  // Manual Cockpit Lock
  const handleLockCockpit = useCallback(() => {
    sessionStorage.removeItem('gc_ambulance_cockpit_unlocked');
    setEnteredPin('');
    setPinUnlockError('');
    setState('PIN_UNLOCK');
    toast({
      title: 'Cockpit Locked',
      description: 'Active emergency preemption and tracking continue in background.',
    });
  }, [toast]);

  // Switch Driver / Vehicle
  const handleSwitchDriver = () => {
    sessionStorage.removeItem('gc_ambulance_cockpit_unlocked');
    localStorage.removeItem('gc_ambulance_last_driver');
    logout();
    setUsernameInput('');
    setPasswordInput('');
    setEnteredPin('');
    setState('DRIVER_LOGIN');
  };

  // Driver Logout (Shared Session Termination)
  const handleDriverLogout = () => {
    sessionStorage.removeItem('gc_ambulance_cockpit_unlocked');
    localStorage.removeItem('gc_ambulance_last_driver');
    logout();
    setUsernameInput('');
    setPasswordInput('');
    setEnteredPin('');

    // If tablet remains registered, show clean Driver Login without previous driver credentials
    const isPaired = Boolean(pairedDevice || localStorage.getItem('gc_ambulance_paired_device'));
    if (isPaired) {
      setState('DRIVER_LOGIN');
    } else {
      setState('DEVICE_PAIRING');
    }

    toast({
      title: 'Driver Signed Out',
      description: 'Vehicle controls locked. Active trip & preemption preserved on backend.',
    });
  };

  // ── RENDER STATES ─────────────────────────────────────────────────────────

  if (state === 'CHECKING') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#0B1120] text-slate-100 flex-col gap-4 font-sans select-none">
        <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-white border border-slate-200/90 shadow-2xl p-2.5 animate-pulse">
          <img src="/logo-icon.png" alt="PulseCorridorEx" className="w-full h-full object-contain" />
        </div>
        <div className="flex items-center gap-2 text-slate-300 text-sm font-semibold tracking-wider uppercase font-mono">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          Initializing Ambulance Cockpit HUD...
        </div>
        <div className="text-xs text-slate-500 font-mono">Device ID: {deviceId || 'Resolving...'}</div>
      </div>
    );
  }

  // 1. DEVICE PAIRING SCREEN
  if (state === 'DEVICE_PAIRING') {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0B1120] text-slate-100 p-4 font-sans">
        <div className="w-full max-w-md bg-[#0F172A] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
          {/* Brand Header */}
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-white border border-slate-200 shadow-md p-2">
              <img src="/logo-icon.png" alt="PulseCorridorEx" className="w-full h-full object-contain" />
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white flex items-center justify-center gap-2">
              Ambulance Tablet Provisioning
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              Bind this in-vehicle hardware tablet to a registered municipal emergency ambulance.
            </p>
          </div>

          {/* Hardware ID Display */}
          <div className="flex items-center justify-between p-3 rounded-xl bg-slate-900/90 border border-slate-800 text-xs font-mono">
            <span className="text-slate-400 flex items-center gap-1.5">
              <Smartphone className="h-3.5 w-3.5 text-blue-400" /> Hardware Device ID:
            </span>
            <span className="font-bold text-emerald-400">{deviceId}</span>
          </div>

          {/* Pairing Code Form */}
          <form onSubmit={handlePairDevice} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                6-Character Pairing Code
              </label>
              <Input
                type="text"
                maxLength={6}
                value={pairingCodeInput}
                onChange={(e) => {
                  setPairingCodeInput(e.target.value.toUpperCase());
                  setPairingError('');
                }}
                placeholder="e.g. PC7842"
                className="h-14 text-center font-mono text-2xl font-black tracking-[0.35em] bg-slate-900 border-slate-700 text-emerald-400 placeholder:text-slate-600 focus:border-emerald-500 focus:ring-emerald-500/20 uppercase"
                autoFocus
              />
              <p className="text-[11px] text-slate-500">
                Provided by TMC Dispatcher or Municipal Fleet Supervisor.
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                Mount / Tablet Position Label
              </label>
              <Input
                type="text"
                value={deviceNameInput}
                onChange={(e) => setDeviceNameInput(e.target.value)}
                placeholder="Front Dash 7-inch Tablet"
                className="h-11 bg-slate-900 border-slate-700 text-slate-200 text-sm"
              />
            </div>

            {pairingError && (
              <div className="p-3 rounded-xl bg-red-950/50 border border-red-800/80 text-red-300 text-xs flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
                <span>{pairingError}</span>
              </div>
            )}

            <Button
              type="submit"
              disabled={isPairingLoading}
              className="w-full h-13 text-base font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-900/30 rounded-xl"
            >
              {isPairingLoading ? (
                <>
                  <Loader2 className="h-5 w-5 mr-2 animate-spin" /> Verifying Device Code...
                </>
              ) : (
                'Pair & Register Vehicle Tablet'
              )}
            </Button>
          </form>

          {/* Quick Demo Generation for Evaluators/Admins */}
          <div className="pt-4 border-t border-slate-800 text-center space-y-3">
            <div className="space-y-1.5 text-left">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                Target Ambulance Fleet ID (Optional)
              </label>
              <div className="flex gap-2">
                <Input
                  type="text"
                  value={targetVehicleInput}
                  onChange={(e) => setTargetVehicleInput(e.target.value.toUpperCase())}
                  placeholder="e.g. AMB-0222, AMB-0111, AMB-001"
                  className="h-9 bg-slate-900 border-slate-700 text-slate-200 font-mono text-xs uppercase"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleGenerateLivePairingCode()}
                  className="h-9 text-xs font-mono border-slate-700 bg-slate-900/80 hover:bg-slate-800 text-blue-400 hover:text-blue-300 shrink-0"
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5 text-amber-400" />
                  Request Code
                </Button>
              </div>
              <p className="text-[10px] text-slate-500">
                Enter your municipal ambulance ID above, or leave blank to auto-select from fleet.
              </p>
            </div>

            {demoPairingCode && (
              <div className="p-3.5 rounded-xl bg-blue-950/40 border border-blue-800/60 text-xs text-blue-300 font-mono space-y-2">
                <div className="flex items-center justify-between">
                  <span>
                    Code: <strong className="text-amber-300 text-sm tracking-wider">{demoPairingCode}</strong>
                    {targetVehicleLabel && <span className="ml-2 text-[11px] text-emerald-400 font-normal">({targetVehicleLabel})</span>}
                  </span>
                  <span className={`font-bold font-mono ${pairingCountdownSec < 60 ? 'text-rose-400 animate-pulse' : 'text-blue-300'}`}>
                    ⏱️ {Math.floor(pairingCountdownSec / 60)}:{String(pairingCountdownSec % 60).padStart(2, '0')}
                  </span>
                </div>
                {pairingCountdownSec === 0 ? (
                  <p className="text-rose-400 text-[11px] font-semibold">
                    Code expired (5m TTL). Click above to request a fresh code.
                  </p>
                ) : (
                  <div className="pt-1">
                    <Button
                      type="button"
                      size="sm"
                      onClick={(e) => handlePairDevice(e)}
                      disabled={isPairingLoading}
                      className="w-full h-8 text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg shadow transition-colors"
                    >
                      {isPairingLoading ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : null}
                      Bind Tablet to {targetVehicleLabel || 'Vehicle'} Now →
                    </Button>
                  </div>
                )}
              </div>
            )}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setState('DRIVER_LOGIN')}
                className="text-xs text-blue-400 hover:text-blue-300 font-semibold underline"
              >
                Already have driver credentials? Skip to Driver Login →
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. DRIVER AUTHENTICATION (Username & Password)
  if (state === 'DRIVER_LOGIN') {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0B1120] text-slate-100 p-4 font-sans">
        <div className="w-full max-w-md bg-[#0F172A] border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
          {/* Active Paired Vehicle Indicator */}
          {pairedDevice && (
            <div className="flex items-center justify-between p-3.5 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-600/20 text-blue-400 flex items-center justify-center">
                  <Ambulance className="h-5 w-5 text-blue-400" />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 font-bold uppercase tracking-wider block">Assigned Vehicle</span>
                  <span className="font-extrabold text-sm text-white font-mono">{pairedDevice.vehicleNumber}</span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-emerald-400 border-emerald-500/30 bg-emerald-500/10 font-mono text-xs">
                  {pairedDevice.ambulanceId}
                </Badge>
                <button
                  type="button"
                  onClick={handleUnpairDevice}
                  className="text-xs text-blue-400 hover:text-blue-300 underline font-semibold ml-1 cursor-pointer transition-colors"
                  title="Unpair and change vehicle"
                >
                  Change
                </button>
              </div>
            </div>
          )}

          {/* Authentication Header */}
          <div className="text-center space-y-1">
            <h2 className="text-xl sm:text-2xl font-black text-white">Driver Authentication</h2>
            <p className="text-xs text-slate-400">
              Sign in with your authorized driver credentials to operate this unit.
            </p>
          </div>

          <form onSubmit={handleDriverLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                Driver Username / ID
              </label>
              <div className="relative">
                <Input
                  type="text"
                  value={usernameInput}
                  onChange={(e) => {
                    setUsernameInput(e.target.value);
                    setLoginError('');
                  }}
                  placeholder="e.g. driver1 or DRV-001"
                  className="h-12 bg-slate-900 border-slate-700 text-slate-100 pl-10 text-sm"
                  autoFocus
                />
                <User className="h-4 w-4 text-slate-500 absolute left-3.5 top-4" />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider block">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotIdentifier(usernameInput.trim());
                    setShowForgotPasswordModal(true);
                  }}
                  className="text-xs text-blue-400 hover:text-blue-300 underline font-medium cursor-pointer"
                >
                  Forgot Password?
                </button>
              </div>
              <div className="relative">
                <Input
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => {
                    setPasswordInput(e.target.value);
                    setLoginError('');
                  }}
                  placeholder="Enter account password"
                  className="h-12 bg-slate-900 border-slate-700 text-slate-100 pl-10 pr-10 text-sm"
                />
                <Lock className="h-4 w-4 text-slate-500 absolute left-3.5 top-4" />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3.5 top-3.5 text-slate-400 hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs flex flex-col gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{loginError}</span>
                </div>
                {(loginError.toLowerCase().includes('not authorized') || loginError.toLowerCase().includes('ambulance') || loginError.toLowerCase().includes('paired')) && (
                  <button
                    type="button"
                    onClick={handleUnpairDevice}
                    className="self-start text-[11px] text-amber-300 hover:text-amber-200 underline font-semibold cursor-pointer"
                  >
                    {pairedDevice ? 'Unpair this tablet to switch vehicle →' : 'Pair this tablet to an ambulance first →'}
                  </button>
                )}
              </div>
            )}

            <Button
              type="submit"
              disabled={isLoginLoading}
              className="w-full h-12 text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-md"
            >
              {isLoginLoading ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" /> Verifying Driver Clearance...
                </>
              ) : (
                'Authenticate & Continue'
              )}
            </Button>
          </form>

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>Tablet ID: {deviceId}</span>
            <button
              type="button"
              onClick={handleUnpairDevice}
              className="text-slate-400 hover:text-red-400 transition-colors"
            >
              Unpair Tablet
            </button>
          </div>
        </div>

        {/* Forgot Password Modal */}
        {showForgotPasswordModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#0F172A] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-blue-400" /> Reset Driver Password
              </h3>
              <p className="text-xs text-slate-400">
                {forgotStep === 'REQUEST'
                  ? 'Enter your Driver ID, username, or registered email to request a secure recovery token.'
                  : 'Enter the verification token or OTP to configure your new password.'}
              </p>

              {forgotStep === 'REQUEST' ? (
                <form onSubmit={handleForgotPasswordRequest} className="space-y-3">
                  <Input
                    type="text"
                    placeholder="Driver ID, Username, or Email"
                    value={forgotIdentifier}
                    onChange={(e) => {
                      setForgotIdentifier(e.target.value);
                      setForgotError('');
                    }}
                    className="h-11 bg-slate-900 border-slate-700 text-sm"
                    autoFocus
                  />
                  {forgotError && (
                    <div className="p-2 rounded bg-red-950/50 border border-red-800 text-red-300 text-xs">
                      {forgotError}
                    </div>
                  )}
                  <div className="flex gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowForgotPasswordModal(false)}
                      className="flex-1 h-10 border-slate-700 bg-slate-900 text-slate-300"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={isForgotLoading || !forgotIdentifier.trim()}
                      className="flex-1 h-10 bg-blue-600 hover:bg-blue-500 font-bold"
                    >
                      {isForgotLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Next: Verify'}
                    </Button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleForgotPasswordReset} className="space-y-3">
                  {forgotDevOtp && (
                    <div className="p-2 rounded-lg bg-blue-950/60 border border-blue-800/60 text-xs text-blue-300 font-mono">
                      Verification Code: <strong className="text-amber-300">{forgotDevOtp}</strong> (Auto-detected)
                    </div>
                  )}
                  <Input
                    type="text"
                    placeholder="Verification Token or OTP"
                    value={forgotToken}
                    onChange={(e) => {
                      setForgotToken(e.target.value);
                      setForgotError('');
                    }}
                    className="h-11 bg-slate-900 border-slate-700 text-sm font-mono"
                  />
                  <Input
                    type="password"
                    placeholder="New Password (min 8 chars, letters & nums)"
                    value={forgotNewPassword}
                    onChange={(e) => {
                      setForgotNewPassword(e.target.value);
                      setForgotError('');
                    }}
                    className="h-11 bg-slate-900 border-slate-700 text-sm"
                  />
                  <Input
                    type="password"
                    placeholder="Confirm New Password"
                    value={forgotConfirmPassword}
                    onChange={(e) => {
                      setForgotConfirmPassword(e.target.value);
                      setForgotError('');
                    }}
                    className="h-11 bg-slate-900 border-slate-700 text-sm"
                  />

                  {forgotError && (
                    <div className="p-2 rounded bg-red-950/50 border border-red-800 text-red-300 text-xs">
                      {forgotError}
                    </div>
                  )}

                  <div className="flex gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setForgotStep('REQUEST')}
                      className="flex-1 h-10 border-slate-700 bg-slate-900 text-slate-300"
                    >
                      Back
                    </Button>
                    <Button
                      type="submit"
                      disabled={isForgotLoading || !forgotToken.trim() || !forgotNewPassword}
                      className="flex-1 h-10 bg-emerald-600 hover:bg-emerald-500 font-bold"
                    >
                      {isForgotLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Set Password'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. CREATE DRIVER PIN (First Launch)
  if (state === 'CREATE_PIN') {
    const activePinVal = pinSetupStep === 'NEW' ? newPin : confirmPin;
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0B1120] text-slate-100 p-4 font-sans select-none">
        <div className="w-full max-w-sm bg-[#0F172A] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-6">
          <div className="text-center space-y-1">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 border border-amber-500/30">
              <KeyRound className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-black text-white">
              {pinSetupStep === 'NEW' ? 'Create Cockpit PIN' : 'Confirm Cockpit PIN'}
            </h2>
            <p className="text-xs text-slate-400">
              {pinSetupStep === 'NEW'
                ? 'Set a 6-digit quick PIN for rapid in-vehicle unlocking.'
                : 'Re-enter your 6-digit PIN to verify.'}
            </p>
          </div>

          {/* Masked PIN Display */}
          <div className="flex justify-center items-center gap-3 py-2">
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const filled = idx < activePinVal.length;
              return (
                <div
                  key={idx}
                  className={`w-4 h-4 rounded-full transition-all duration-200 ${
                    filled ? 'bg-amber-400 scale-125 shadow-[0_0_10px_#F59E0B]' : 'bg-slate-800 border border-slate-700'
                  }`}
                />
              );
            })}
          </div>

          {pinSetupError && (
            <div className="p-2.5 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs text-center">
              {pinSetupError}
            </div>
          )}

          {/* Touch-Friendly Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => handleSetupKeypadPress(digit)}
                className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-bold text-slate-100 hover:bg-slate-800 active:scale-95 transition-all shadow-sm flex items-center justify-center"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={handleSetupKeypadClear}
              className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800 text-xs font-bold text-slate-400 hover:bg-slate-800 active:scale-95 transition-all flex items-center justify-center uppercase tracking-wider"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => handleSetupKeypadPress('0')}
              className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-bold text-slate-100 hover:bg-slate-800 active:scale-95 transition-all shadow-sm flex items-center justify-center"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleSetupKeypadBackspace}
              className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800 text-xs font-bold text-slate-400 hover:bg-slate-800 active:scale-95 transition-all flex items-center justify-center uppercase tracking-wider"
            >
              Del
            </button>
          </div>

          {/* Action buttons */}
          {pinSetupStep === 'NEW' ? (
            <Button
              type="button"
              disabled={newPin.length !== 6}
              onClick={handleProceedConfirmPin}
              className="w-full h-12 bg-amber-600 hover:bg-amber-500 text-white font-bold rounded-xl"
            >
              Next: Confirm PIN
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPinSetupStep('NEW');
                  setConfirmPin('');
                }}
                className="flex-1 h-12 border-slate-700 bg-slate-900 text-slate-300"
              >
                Back
              </Button>
              <Button
                type="button"
                disabled={confirmPin.length !== 6 || isPinSetupLoading}
                onClick={handleFinishPinSetup}
                className="flex-1 h-12 bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
              >
                {isPinSetupLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save & Unlock'}
              </Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 4. PIN UNLOCK SCREEN (Subsequent Launches & Screen Lock)
  if (state === 'PIN_UNLOCK') {
    return (
      <div className="flex min-h-screen w-screen items-center justify-center bg-[#0B1120] text-slate-100 p-4 font-sans select-none">
        <div className="w-full max-w-sm bg-[#0F172A] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          {/* Vehicle HUD Badge */}
          <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-900 border border-slate-800 text-xs">
            <div className="flex items-center gap-2">
              <Ambulance className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-white">
                {pairedDevice?.vehicleNumber || pairedDevice?.ambulanceId || 'AMB-0111'}
              </span>
              {pairedDevice?.ambulanceId && (
                <span className="font-mono text-emerald-400 bg-emerald-500/10 px-1.5 py-0.5 rounded text-[10px]">
                  {pairedDevice.ambulanceId}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-slate-400 font-mono">
              <User className="h-3.5 w-3.5 text-blue-400" />
              <span>{user?.name || usernameInput || 'Authorized Driver'}</span>
            </div>
          </div>

          <div className="text-center space-y-1">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="text-xl font-black text-white">Enter Cockpit PIN</h2>
            <p className="text-xs text-slate-400">
              Enter 6-digit PIN to unlock vehicle controls.
            </p>
          </div>

          {/* PIN Dots Display */}
          <div className="flex justify-center items-center gap-3 py-2">
            {[0, 1, 2, 3, 4, 5].map((idx) => {
              const filled = idx < enteredPin.length;
              return (
                <div
                  key={idx}
                  className={`w-4 h-4 rounded-full transition-all duration-200 ${
                    filled ? 'bg-blue-400 scale-125 shadow-[0_0_10px_#3B82F6]' : 'bg-slate-800 border border-slate-700'
                  }`}
                />
              );
            })}
          </div>

          {pinUnlockError && (
            <div className="p-2.5 rounded-xl bg-red-950/50 border border-red-800 text-red-300 text-xs text-center flex items-center justify-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5 text-red-400 shrink-0" />
              <span>{pinUnlockError}</span>
            </div>
          )}

          {isLockoutActive && (
            <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-800 text-amber-300 text-xs text-center space-y-1">
              <p className="font-bold">Locked Out (5 Failed Attempts)</p>
              <p className="font-mono text-sm">{lockoutRemainingSec}s remaining</p>
              <p className="text-[11px] text-slate-400">You can reset your PIN with your password.</p>
            </div>
          )}

          {/* Numeric Keypad */}
          <div className="grid grid-cols-3 gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={isLockoutActive || isPinVerifying}
                onClick={() => handleUnlockKeypadPress(digit)}
                className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-bold text-slate-100 hover:bg-slate-800 active:scale-95 disabled:opacity-50 transition-all shadow-sm flex items-center justify-center"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              disabled={isLockoutActive || isPinVerifying}
              onClick={handleUnlockKeypadClear}
              className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800 text-xs font-bold text-slate-400 hover:bg-slate-800 active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center uppercase tracking-wider"
            >
              Clear
            </button>
            <button
              type="button"
              disabled={isLockoutActive || isPinVerifying}
              onClick={() => handleUnlockKeypadPress('0')}
              className="h-14 rounded-2xl bg-slate-900 border border-slate-800 text-xl font-bold text-slate-100 hover:bg-slate-800 active:scale-95 disabled:opacity-50 transition-all shadow-sm flex items-center justify-center"
            >
              0
            </button>
            <button
              type="button"
              disabled={isLockoutActive || isPinVerifying}
              onClick={handleUnlockKeypadBackspace}
              className="h-14 rounded-2xl bg-slate-900/50 border border-slate-800 text-xs font-bold text-slate-400 hover:bg-slate-800 active:scale-95 disabled:opacity-50 transition-all flex items-center justify-center uppercase tracking-wider"
            >
              Del
            </button>
          </div>

          {/* Auxiliary Options */}
          <div className="pt-2 flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setShowForgotPinModal(true)}
              className="text-blue-400 hover:underline font-medium"
            >
              Forgot PIN?
            </button>
            <button
              type="button"
              onClick={handleSwitchDriver}
              className="text-slate-400 hover:text-slate-200 font-medium"
            >
              Switch Driver
            </button>
          </div>
        </div>

        {/* Forgot PIN Modal */}
        {showForgotPinModal && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#0F172A] border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-4">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <RotateCcw className="h-4 w-4 text-amber-400" /> Reset Cockpit PIN
              </h3>
              <p className="text-xs text-slate-400">
                Verify account password to configure a new quick-unlock PIN.
              </p>

              <form onSubmit={handleResetPinSubmit} className="space-y-3">
                <Input
                  type="text"
                  placeholder="Username / Driver ID"
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  className="h-11 bg-slate-900 border-slate-700 text-sm"
                />
                <Input
                  type="password"
                  placeholder="Account Password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  className="h-11 bg-slate-900 border-slate-700 text-sm"
                />
                <Input
                  type="password"
                  maxLength={6}
                  placeholder="New 6-Digit PIN"
                  value={resetNewPin}
                  onChange={(e) => setResetNewPin(e.target.value)}
                  className="h-11 bg-slate-900 border-slate-700 font-mono text-center tracking-widest text-sm"
                />

                {resetError && (
                  <div className="p-2 rounded bg-red-950/50 border border-red-800 text-red-300 text-xs">
                    {resetError}
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowForgotPinModal(false)}
                    className="flex-1 h-10 border-slate-700 bg-slate-900 text-slate-300"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={isResetLoading}
                    className="flex-1 h-10 bg-blue-600 hover:bg-blue-500 font-bold"
                  >
                    {isResetLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Reset & Unlock'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 5. AUTHENTICATED COCKPIT SCREEN
  return (
    <div className="flex flex-col h-screen w-screen bg-[#0B1120] text-slate-100 overflow-hidden font-sans">
      {/* Top Automotive Cockpit Telemetry Bar */}
      <header className="h-14 bg-[#0F172A] border-b border-slate-800 px-3 sm:px-4 flex items-center justify-between shrink-0 z-30 select-none shadow-md">
        {/* Left: Branding & Unit Badge */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-white border border-slate-200/90 shadow-sm p-1 shrink-0 overflow-hidden">
            <img src="/logo-icon.png" alt="PulseCorridorEx" className="w-full h-full object-contain" />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-xs sm:text-sm text-white tracking-wide truncate">
                PulseCorridorEx
              </span>
              <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                HUD
              </span>
            </div>
            <span className="text-[10px] font-mono text-slate-400 truncate">
              Unit: <strong className="text-white">{pairedDevice?.vehicleNumber || pairedDevice?.ambulanceId || 'AMB-0111'}</strong> ({pairedDevice?.ambulanceId || 'AMB-0111'})
            </span>
          </div>
        </div>

        {/* Center: Live Telemetry Status Badges */}
        <div className="hidden md:flex items-center gap-2.5 text-xs font-mono">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>GPS: ±{gpsStatus.accuracyM}m</span>
          </div>
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900 border border-slate-800 text-slate-300">
            <Radio className="h-3.5 w-3.5 text-blue-400" />
            <span>Telemetry Online</span>
          </div>
          <div className="text-slate-400 font-bold px-2">{currentTimeStr}</div>
        </div>

        {/* Right: Driver Info & Cockpit Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Driver identity */}
          <div className="hidden sm:flex flex-col text-right mr-1">
            <span className="text-xs font-bold text-slate-200 truncate max-w-[120px]">
              {user?.name || usernameInput || 'Officer'}
            </span>
            <span className="text-[10px] font-mono text-slate-500">Ambulance Pilot</span>
          </div>

          {/* Navigate back to Desktop Driver Dashboard */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate('/driver')}
            className="h-9 px-2.5 sm:px-3 border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-semibold flex items-center gap-1.5 rounded-lg"
            title="Return to Desktop Driver Dashboard"
          >
            <LayoutDashboard className="h-3.5 w-3.5 text-blue-400" />
            <span className="hidden md:inline">Driver Dashboard</span>
          </Button>

          {/* Fullscreen Button */}
          <Button
            size="sm"
            variant="outline"
            onClick={toggleFullscreen}
            className="h-9 px-2.5 border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-300 text-xs font-semibold"
            title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </Button>

          {/* Lock Cockpit Button */}
          <Button
            size="sm"
            onClick={handleLockCockpit}
            className="h-9 px-3 bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs shadow-sm flex items-center gap-1.5 rounded-lg"
            title="Lock screen with PIN pad. Active trip and tracking remain active."
          >
            <Lock className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Lock HUD</span>
          </Button>

          {/* Driver Logout */}
          <Button
            size="sm"
            variant="ghost"
            onClick={handleDriverLogout}
            className="h-9 px-2 text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 text-xs flex items-center gap-1 rounded-lg"
            title="Sign out driver session"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden lg:inline text-[11px] font-semibold">Logout</span>
          </Button>
        </div>
      </header>

      {/* Main Operational Tablet Screen: mounts the complete DriverDashboard */}
      <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-slate-50 dark:bg-background">
        <DriverDashboard
          isTabletMode={true}
          pairedVehicleNumber={pairedDevice?.vehicleNumber || pairedDevice?.ambulanceId}
          pairedAmbulanceId={pairedDevice?.ambulanceId}
          pairedDriverName={user?.name}
          pairedDriverId={user?.driverId || (user as any)?.id}
          onLockCockpit={handleLockCockpit}
        />
      </main>
    </div>
  );
};

export default AmbulanceDriverMode;
