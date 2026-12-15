OFFLINE TEST SYSTEM
===================
Recommended: run the Python server on one computer, then open its local URL on nearby
devices. The devices need to be on the same Wi-Fi/local network, but that network does
not need internet access. You do not need to copy the project folder onto each device.

On Windows, double-click start-server.bat. If Windows Firewall asks, allow Python on
your private/local network. Keep the server window open. It prints URLs such as
http://192.168.1.25:8000/; give that URL to users on the same network.
It also prints an 8-digit host administrator code. Keep that code private. This
requires Python 3.7 or newer on the host computer.

Alternatively, with Python 3 installed, open a terminal in this folder and run:
  python server.py

To choose another port:
  python server.py --port 8080

The host computer must stay on and connected to the local network while people use
the app. If a device cannot connect, check that it is on the same Wi-Fi, that the
displayed host IPv4 address is current, and that Windows Firewall permits Python on
the private network.

You can still open index.html directly, but that mode only works on that device.


PUBLISHING TESTS FOR OTHER DEVICES
----------------------------------
1. Open the local URL on the host computer and create/edit a test in the Teacher area.
2. Select "Publish to LAN". Enter the 8-digit host administrator code shown in the
   server window. The app displays a 6-digit test code; give that test code to students.
3. Students open the same local URL on their devices, choose "I am a student", and
   enter the test code. They do not need a test file.
4. When students submit while connected to the host, results are saved on the host.
   In Teacher > Results, select the test and choose "Sync results from host".
5. If the host is temporarily unreachable at submission time, students can retry from
   the submission page while connected. The existing result-file export/import remains
   available as a fallback.

The host stores published tests and submitted results in offline-tests.sqlite3 beside
the server script. Back up that file with the server stopped. The app's Settings backup
is still for the current browser's local data and does not include the server database.
Test edits are local until you select "Update on host".

The browser fetches a published test to display it, but does not save that test in the
student browser's local storage. In-progress answers and the student's submission slip
are saved in that browser so a refresh or temporary network loss does not erase work.
The host tells browsers not to cache the app files or test responses. The project folder
itself stays on the host computer.

This server is intended for a trusted local network. It uses plain HTTP and does not
provide encrypted connections. Anyone on the local network with a test code can fetch
that test. The host administrator code is required to publish tests or retrieve results.


HOW TEST DATA WORKS
-------------------
Published tests and their submitted results are stored on the host. Unpublished tests
and in-progress work remain in the browser. Files are still supported as a fallback:

  Teacher  -->  test file (.json)    -->  Students
  Students -->  result file (.json)  -->  Teacher


FOR TEACHERS
------------
1. Open the site and choose "I am a teacher". Create a PIN the first time.
2. Tests tab:
   - "+ New test" to type questions, or
   - "Import questions (CSV or JSON)" to upload a file (see samples/sample-questions.csv),
   - "Download CSV template" gives you a blank file to fill in with Excel.
3. Question types: multiple choice, multiple select, true/false, fill in the blank.
   For fill-in questions, list every accepted answer. Capital letters, extra spaces and
   a full stop at the end are ignored.
4. Set the time limit, pass mark and what students see after submitting.
5. Click "Publish to LAN" and give students the displayed code, or click "Export test file"
   and share the file manually. A ready-made example is samples/sample-test.json.
6. For published tests, choose "Sync results from host" in Results. For file-based tests,
   collect result files and choose "Import result files" (you can select many at once).
7. Fill-in answers that did not match your list are highlighted. Open the student and type
   the marks you want to give.
8. "Export to CSV" opens in Excel.

If students take the test on the SAME computer as the teacher: tick "Open for students on
this device" on the test. Results then appear in the Results tab automatically.

BACK UP your work (Settings > Download backup). Clearing the browser's site data deletes it.


CSV FILE FORMAT
---------------
Columns: type, question, option1 ... option6, answer, marks

  type      mcq | multi | tf | fill
  answer    mcq: a letter (A-F) or the option number.   multi: letters joined by ; (A;C)
            tf: TRUE or FALSE.                           fill: accepted answers joined by |
  marks     optional, default 1

Fill the options from option1 with no gaps. Save from Excel as "CSV UTF-8".


FOR STUDENTS
------------
1. Choose "I am a student" and enter the 6-digit code from your teacher. Or choose "Choose
   test file" if your teacher shared a file instead.
2. Enter your full name and index number, then start.
3. Answers save automatically in this browser. If the page closes or power goes off, open
   the site again and enter the same test code, name and index number to continue. The timer
   keeps running.
4. Use "Review & submit" when finished. After you submit, answers cannot be changed.
5. For a test opened with a code, submit while connected to the host so the result is saved
   there. If sending fails, reconnect to the local network and use "Retry sending to host".
   File-based tests still need the result file given to the teacher.


THINGS TO KNOW
--------------
- The app is designed for a trusted local network, not as a secure online exam platform. The
  host checks one submitted result per index number for a published test, but it does not
  reserve an index when a student starts. A determined student may inspect answers delivered
  to their browser or clear local in-progress data.
- "Left page" in the results counts every time a student switched tab or app, and also page refreshes.
- The answer key in published tests and test files is encoded to hide it from casual viewing
  only; it is not secure against a determined student.
- The teacher PIN keeps students out of the teacher area on a shared computer. It is not
  strong security. The separate host administrator code protects publishing and result sync;
  never share it with students.
- Use a normal browser window, not a private/incognito one, or nothing will be saved.
- Different browsers on the same computer keep separate local data. Published tests/results
  remain in the host database, not in the browser backup.
