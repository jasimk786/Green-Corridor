import React, { useState, useEffect } from 'react';
import { AdminLayout } from '@/components/AdminLayout';
import { adminApi } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Router, Search, Loader2 } from 'lucide-react';
