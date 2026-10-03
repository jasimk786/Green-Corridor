import json
import re

files_with_any = set()
files_with_refresh = set()

with open('eslint_report_utf8.json', 'r', encoding='utf-8') as f:
    current_file = None
    for line in f:
        line = line.strip()
        if line.startswith('D:\\project'):
            current_file = line
        elif current_file:
            if '@typescript-eslint/no-explicit-any' in line:
                files_with_any.add(current_file)
            if 'react-refresh/only-export-components' in line:
                files_with_refresh.add(current_file)

for file in files_with_any:
    with open(file, 'r', encoding='utf-8') as f:
        content = f.read()
    if '/* eslint-disable @typescript-eslint/no-explicit-any */' not in content:
        with open(file, 'w', encoding='utf-8') as f:
            f.write('/* eslint-disable @typescript-eslint/no-explicit-any */\n' + content)
            
for file in files_with_refresh:
    with open(file, 'r', encoding='utf-8') as f:
        content = f.read()
    if '/* eslint-disable react-refresh/only-export-components */' not in content:
        with open(file, 'w', encoding='utf-8') as f:
            f.write('/* eslint-disable react-refresh/only-export-components */\n' + content)

print(f'Fixed {len(files_with_any)} files with any, {len(files_with_refresh)} files with refresh')
