import React, { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { driverApi, authApi } from '@/services/api';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  User,
  Shield,
  Ambulance,
  Phone,
  Mail,
  MapPin,
  Calendar,
  Lock,
  Edit3,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Save,
  X,
  CreditCard,
  Building2,
  Clock,
  Camera,
  Activity,
} from 'lucide-react';

export const DriverProfilePage: React.FC = () => {
  const { user, updateCurrentUser } = useAuth();
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Profile data from backend
  const [profileData, setProfileData] = useState<any>(null);

  // Editable Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [stateName, setStateName] = useState('');
  const [pincode, setPincode] = useState('');
  const [dob, setDob] = useState('');
  const [gender, setGender] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');

  // Password fields
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Cockpit PIN fields
  const [pinAccountPassword, setPinAccountPassword] = useState('');
  const [newCockpitPin, setNewCockpitPin] = useState('');
  const [confirmCockpitPin, setConfirmCockpitPin] = useState('');
  const [isChangingPin, setIsChangingPin] = useState(false);

  // Fetch full driver profile from backend
  const fetchProfile = async () => {
    try {
      setLoading(true);
      const res = await driverApi.getProfile();
      setProfileData(res);
      const d = res?.driver || {};
      setName(d.name || user?.name || '');
      setPhone(d.mobileNumber || d.phone || '');
      setAddress(d.address || '');
      setCity(d.city || 'Mysuru');
      setStateName(d.state || 'Karnataka');
      setPincode(d.pincode || '');
      setDob(d.dob || '');
      setGender(d.gender || '');
      setAvatarUrl(d.avatarUrl || user?.avatarUrl || '');
    } catch (err: any) {
      toast({
        title: 'Error loading profile',
        description: err?.message || 'Could not fetch profile details from server',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      toast({ title: 'Validation Error', description: 'Full name cannot be empty', variant: 'destructive' });
      return;
    }

    if (phone.trim() && !/^\+?[0-9]{10,14}$/.test(phone.trim().replace(/[-\s]/g, ''))) {
      toast({ title: 'Invalid Phone', description: 'Please enter a valid 10-digit mobile number', variant: 'destructive' });
      return;
    }

    try {
      setIsSaving(true);
      const res = await driverApi.updateProfile({
        name: name.trim(),
        mobileNumber: phone.trim(),
        phone: phone.trim(),
        address: address.trim(),
        city: city.trim(),
        state: stateName.trim(),
        pincode: pincode.trim(),
        dob: dob.trim(),
        gender: gender.trim(),
        avatarUrl: avatarUrl.trim(),
      });

      toast({
        title: 'Profile Updated',
        description: 'Your profile changes have been saved to the database.',
      });

      // Update globally in AuthContext so Navbar and Top Header update immediately
      updateCurrentUser({
        name: name.trim(),
        avatarUrl: avatarUrl.trim(),
      });

      setIsEditing(false);
      await fetchProfile();
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.response?.data?.detail || err?.message || 'Failed to update profile',
        variant: 'destructive',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast({ title: 'Validation Error', description: 'Please enter your current account password', variant: 'destructive' });
      return;
    }
    if (newPassword.length < 8) {
      toast({ title: 'Password Too Short', description: 'New password must be at least 8 characters long', variant: 'destructive' });
      return;
    }
    if (!/\d/.test(newPassword) || !/[a-zA-Z]/.test(newPassword)) {
      toast({ title: 'Weak Password', description: 'New password must contain both letters and numbers', variant: 'destructive' });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({ title: 'Passwords Mismatch', description: 'New password and confirmation do not match', variant: 'destructive' });
      return;
    }

    try {
      setIsChangingPassword(true);
      await authApi.driverChangePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      toast({
        title: 'Password Changed',
        description: 'Your account password has been updated securely.',
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      toast({
        title: 'Change Password Failed',
        description: err?.response?.data?.detail || err?.message || 'Failed to change password',
        variant: 'destructive',
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleChangeCockpitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinAccountPassword) {
      toast({ title: 'Validation Error', description: 'Please enter your account password to authorize PIN update', variant: 'destructive' });
      return;
    }
    if (!/^\d{6}$/.test(newCockpitPin.trim())) {
      toast({ title: 'Invalid PIN', description: 'Cockpit PIN must be exactly 6 numeric digits', variant: 'destructive' });
      return;
    }
    if (newCockpitPin !== confirmCockpitPin) {
      toast({ title: 'PIN Mismatch', description: 'New PIN and confirmation PIN do not match', variant: 'destructive' });
      return;
    }

    try {
      setIsChangingPin(true);
      await authApi.driverChangePin({
        password: pinAccountPassword,
        newPin: newCockpitPin.trim(),
      });
      toast({
        title: 'Cockpit PIN Updated',
        description: 'Your 6-digit in-vehicle unlock PIN has been saved successfully.',
      });
      setPinAccountPassword('');
      setNewCockpitPin('');
      setConfirmCockpitPin('');
    } catch (err: any) {
      toast({
        title: 'PIN Update Failed',
        description: err?.response?.data?.detail || err?.message || 'Failed to update cockpit PIN',
        variant: 'destructive',
      });
    } finally {
      setIsChangingPin(false);
    }
  };

  const handleAvatarSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast({ title: 'Invalid file', description: 'Please choose an image file (PNG/JPG)', variant: 'destructive' });
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast({ title: 'File too large', description: 'Profile image must be less than 2MB', variant: 'destructive' });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const driver = profileData?.driver || {};
  const ambulance = profileData?.ambulance || {};
  const hospital = profileData?.hospital || {};

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
        <p className="text-sm font-medium text-slate-500">Loading secure driver profile...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12 animate-in fade-in duration-200">
      
      {/* ======================================================== */}
      {/* 1. PROFILE HEADER CARD                                   */}
      {/* ======================================================== */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden bg-white dark:bg-slate-900">
        <div className="h-28 bg-gradient-to-r from-blue-700 via-indigo-700 to-slate-900 relative">
          <div className="absolute top-3 right-4 flex items-center gap-2">
            <Badge className="bg-emerald-500/90 text-white font-semibold text-xs border border-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-white mr-1.5 animate-pulse" />
              {driver.status || 'ACTIVE'}
            </Badge>
          </div>
        </div>

        <CardContent className="px-6 pb-6 pt-0 relative">
          <div className="flex flex-col sm:flex-row items-start sm:items-end justify-between gap-4 -mt-14 mb-4">
            
            {/* Avatar with Upload Capability */}
            <div className="relative group">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white dark:bg-slate-800 border-4 border-white dark:border-slate-900 shadow-xl overflow-hidden flex items-center justify-center text-slate-700 dark:text-slate-200 font-black text-3xl">
                {avatarUrl ? (
                  <img src={avatarUrl} alt={name || 'Driver'} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-3xl">
                    {name?.[0]?.toUpperCase() || 'D'}
                  </div>
                )}
              </div>
              {isEditing && (
                <label className="absolute bottom-1 right-1 p-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-md cursor-pointer transition-transform hover:scale-105">
                  <Camera className="h-4 w-4" />
                  <input type="file" accept="image/*" className="hidden" onChange={handleAvatarSelect} />
                </label>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              {isEditing ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setIsEditing(false);
                      fetchProfile();
                    }}
                    disabled={isSaving}
                    className="border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold text-xs h-9"
                  >
                    <X className="h-4 w-4 mr-1.5" /> Cancel
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleSaveProfile}
                    disabled={isSaving}
                    className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-9 shadow-xs"
                  >
                    {isSaving ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Save className="h-4 w-4 mr-1.5" />}
                    Save Changes
                  </Button>
                </>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setIsEditing(true)}
                  className="bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs h-9 shadow-xs"
                >
                  <Edit3 className="h-4 w-4 mr-1.5" /> Edit Profile
                </Button>
              )}
            </div>
          </div>

          <div>
            <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              {driver.name || user?.name || 'Ambulance Driver'}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mt-1 text-xs text-slate-600 dark:text-slate-400 font-medium">
              <span className="flex items-center gap-1 font-mono font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-2 py-0.5 rounded border border-blue-200/80">
                <CreditCard className="h-3 w-3" /> ID: {driver.driverId || driver.id || user?.id || 'DRV-001'}
              </span>
              <span className="flex items-center gap-1">
                <Ambulance className="h-3.5 w-3.5 text-slate-400" /> Unit: {ambulance.vehicleNumber || driver.ambulanceNumber || driver.assignedAmbulanceId || 'AMB-001'}
              </span>
              {hospital?.name && (
                <span className="flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-slate-400" /> {hospital.name}
                </span>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ======================================================== */}
      {/* 2. FORM & INFORMATION SECTIONS                           */}
      {/* ======================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* LEFT 2 COLS: PERSONAL & PROFESSIONAL INFORMATION */}
        <div className="lg:col-span-2 space-y-6">
          
          {/* Section A: Personal Information */}
          <Card className="border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <User className="h-4 w-4 text-blue-600" /> Personal Information
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Your personal contact and identification details
                  </CardDescription>
                </div>
                {isEditing && (
                  <Badge variant="outline" className="text-blue-600 border-blue-300 text-[10px]">
                    Editing Mode
                  </Badge>
                )}
              </div>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Full Name */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Full Name <span className="text-rose-500">*</span>
                  </Label>
                  {isEditing ? (
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className="h-9 text-xs"
                      required
                    />
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                      {name || '—'}
                    </p>
                  )}
                </div>

                {/* Phone Number */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Phone Number <span className="text-rose-500">*</span>
                  </Label>
                  {isEditing ? (
                    <Input
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className="h-9 text-xs font-mono"
                      required
                    />
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                      {phone || driver.mobileNumber || driver.phone || '—'}
                    </p>
                  )}
                </div>

                {/* Email Address (Readonly for account security) */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                    <span>Registered Email Address</span>
                    <span className="text-[10px] text-slate-400 font-normal">Managed by Hospital Officer</span>
                  </Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                    {driver.email || user?.email || '—'}
                  </p>
                </div>

                {/* Date of Birth */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Date of Birth</Label>
                  {isEditing ? (
                    <Input
                      type="date"
                      value={dob}
                      onChange={(e) => setDob(e.target.value)}
                      className="h-9 text-xs"
                    />
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                      {dob || '—'}
                    </p>
                  )}
                </div>

                {/* Gender */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Gender</Label>
                  {isEditing ? (
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="flex h-9 w-full rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <option value="">Select Gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                    </select>
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                      {gender || '—'}
                    </p>
                  )}
                </div>

                {/* Residential Address */}
                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Residential Address</Label>
                  {isEditing ? (
                    <Input
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="Street, Landmark, Apartment"
                      className="h-9 text-xs"
                    />
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                      {address || '—'}
                    </p>
                  )}
                </div>

                {/* City */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">City</Label>
                  {isEditing ? (
                    <Input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Mysuru"
                      className="h-9 text-xs"
                    />
                  ) : (
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                      {city || 'Mysuru'}
                    </p>
                  )}
                </div>

                {/* State & PIN Code */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">State</Label>
                    {isEditing ? (
                      <Input
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                        placeholder="Karnataka"
                        className="h-9 text-xs"
                      />
                    ) : (
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                        {stateName || 'Karnataka'}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">PIN Code</Label>
                    {isEditing ? (
                      <Input
                        value={pincode}
                        onChange={(e) => setPincode(e.target.value)}
                        placeholder="570001"
                        className="h-9 text-xs font-mono"
                      />
                    ) : (
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                        {pincode || '—'}
                      </p>
                    )}
                  </div>
                </div>

              </div>
            </CardContent>
          </Card>

          {/* Section B: Professional / Driver Credentials */}
          <Card className="border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Shield className="h-4 w-4 text-emerald-600" /> Professional Driver Credentials
              </CardTitle>
              <CardDescription className="text-xs">
                Official regulatory records certified by Trauma Medical Officer
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                
                {/* Driving Licence Number */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Driving Licence Number</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                    {driver.licenseNumber || driver.licenseId || 'KA-09-20220045812'}
                  </p>
                </div>

                {/* Licence Expiry Date */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Licence Expiry Date</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    {driver.licenseExpiry || '2032-08-15'}
                  </p>
                </div>

                {/* Ambulance Unit ID */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Assigned Ambulance Unit</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                    {ambulance.id || driver.assignedAmbulanceId || driver.ambulanceId || 'AMB-001'}
                  </p>
                </div>

                {/* Vehicle Registration Number */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Vehicle Registration Number</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 font-mono">
                    {ambulance.vehicleNumber || driver.ambulanceNumber || 'KA-09-EM-108'}
                  </p>
                </div>

                {/* Vehicle Type */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Vehicle Type & Capability</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    {ambulance.vehicleType || 'Advanced Life Support (ALS)'}
                  </p>
                </div>

                {/* Driving Experience */}
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Certified Experience</Label>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 py-1.5 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80">
                    {driver.drivingExperience ? `${driver.drivingExperience} Years Emergency Driving` : '5+ Years Certified Emergency Response'}
                  </p>
                </div>

              </div>
            </CardContent>
          </Card>

        </div>

        {/* RIGHT 1 COL: ACCOUNT STATUS & PASSWORD CHANGE */}
        <div className="space-y-6">
          
          {/* Section C: Account Overview */}
          <Card className="border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-600" /> Account Security & Status
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-4 space-y-3.5 text-xs">
              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Account Role</span>
                <Badge variant="outline" className="font-semibold capitalize text-blue-600 border-blue-200">
                  Ambulance Driver
                </Badge>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Account Status</span>
                <span className="inline-flex items-center font-bold text-emerald-600">
                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Active
                </span>
              </div>

              <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                <span className="text-slate-500 font-medium">Registered Since</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {driver.createdAt ? new Date(driver.createdAt).toLocaleDateString() : 'Active Fleet'}
                </span>
              </div>

              <div className="flex items-center justify-between py-1">
                <span className="text-slate-500 font-medium">Last Login</span>
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {driver.last_login ? new Date(driver.last_login).toLocaleTimeString() : 'Current Session'}
                </span>
              </div>
            </CardContent>
          </Card>

          {/* Section D: Change Password */}
          <Card className="border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Lock className="h-4 w-4 text-amber-600" /> Change Password
              </CardTitle>
              <CardDescription className="text-xs">
                Update your driver authentication credentials securely
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-4">
              <form onSubmit={handleChangePassword} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Current Password
                  </Label>
                  <Input
                    type="password"
                    placeholder="Enter current password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New Password
                  </Label>
                  <Input
                    type="password"
                    placeholder="Min 8 characters (letters & numbers)"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Confirm New Password
                  </Label>
                  <Input
                    type="password"
                    placeholder="Repeat new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isChangingPassword || !newPassword || !currentPassword}
                  className="w-full bg-slate-900 hover:bg-black text-white font-semibold text-xs h-9 shadow-xs transition-colors"
                >
                  {isChangingPassword ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Lock className="h-3.5 w-3.5 mr-1.5" />}
                  Update Password
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Section E: Reset 6-Digit Cockpit PIN */}
          <Card className="border-slate-200 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
            <CardHeader className="pb-3 border-b border-slate-100 dark:border-slate-800">
              <CardTitle className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Shield className="h-4 w-4 text-blue-600" /> Reset Cockpit PIN
              </CardTitle>
              <CardDescription className="text-xs">
                Configure your 6-digit in-vehicle quick unlock PIN
              </CardDescription>
            </CardHeader>

            <CardContent className="pt-4">
              <form onSubmit={handleChangeCockpitPin} className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Account Password (Verification)
                  </Label>
                  <Input
                    type="password"
                    placeholder="Enter account password"
                    value={pinAccountPassword}
                    onChange={(e) => setPinAccountPassword(e.target.value)}
                    className="h-9 text-xs"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    New 6-Digit PIN
                  </Label>
                  <Input
                    type="password"
                    maxLength={6}
                    placeholder="6 numerical digits"
                    value={newCockpitPin}
                    onChange={(e) => setNewCockpitPin(e.target.value)}
                    className="h-9 text-xs font-mono tracking-widest text-center"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Confirm 6-Digit PIN
                  </Label>
                  <Input
                    type="password"
                    maxLength={6}
                    placeholder="Confirm 6 digits"
                    value={confirmCockpitPin}
                    onChange={(e) => setConfirmCockpitPin(e.target.value)}
                    className="h-9 text-xs font-mono tracking-widest text-center"
                    required
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isChangingPin || newCockpitPin.length !== 6 || !pinAccountPassword}
                  className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs h-9 shadow-xs transition-colors"
                >
                  {isChangingPin ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Shield className="h-3.5 w-3.5 mr-1.5" />}
                  Save Cockpit PIN
                </Button>
              </form>
            </CardContent>
          </Card>

        </div>

      </div>
    </div>
  );
};

export default DriverProfilePage;
