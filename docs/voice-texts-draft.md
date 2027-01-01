# نصوص الرسائل الصوتية

وافق عليها علاء في 1 يناير 2027 مع ثلاث إضافات، ووُضعت في الكود في اليوم نفسه. **المرجع الآن هو الملفات نفسها** (`PrivacyPolicy.tsx` و`public/privacy.html` و`public/delete-account.html` والدليل)، وهذه المسودة للتاريخ.

ما زاد على المسودة أو اختلف عنها:

- **للأهل:** فقرة مستقلة في قسم الأطفال. وفيها ما يفعله الكود: إيقاف الشات يوقف معه المجموعات والصور والصوت، وإيقاف الصور أو الصوت يكون للاثنين معاً، ويمنع الإرسال لا الوصول.
- **بلاغات المجموعات بعد حذف الحساب:** فقرة مستقلة في السياسة، ومختصرها في صفحة الحذف.
- **الحد اليومي للتطبيق:** جملة في قسمي الصوت في الدليل.
- فقرة "إيقاف الصور": زادت جملة أن الإيقاف يستمر بعد المخالفة الصحيحة حتى ترفعه الإدارة، لتطابق فقرة الصوت والكود.
- دليل حذف الحساب ظاهر للجميع، فكُتب فيه "نسخة مما أُبلغ عنه" بلا ذكر الصوت.
- **لم يوضع بعد:** نص سؤال العمر (`AgeGate.tsx`) ورسالتا الإغلاق. يظهر السؤال قبل أن يعرف التطبيق هل الصوت ظاهر، فيُوضع عند قرار إظهار الصوت. وجملة العمر الخاصة بالصوت موجودة في قسم الصوت في الدليل.
- الشروط لم تتغير.

## 1. سياسة الخصوصية (`PrivacyPolicy.tsx` و`public/privacy.html`)

### فقرات جديدة بعد "الإبلاغ عن صورة"

**الرسائل الصوتية:** إذا كانت الرسائل الصوتية متاحة في التطبيق يمكنك إرسال رسالة صوتية حتى 60 ثانية إلى صديق أو مجموعة. لا يعمل الميكروفون إلا عندما تضغط زر التسجيل، ولا تُرسل الرسالة إلا عندما تضغط زر الإرسال. نحفظ التسجيل ومدته وشكل موجته، ومرسله ومن أُرسل إليه ووقته وحجمه، وعدد الرسائل الصوتية التي ترسلها وتفتحها كل يوم. ويزيل خادمنا من الملف البيانات المخفية. يشفّر خادمنا التسجيل قبل حفظه لدى Backblaze، فلا يستطيع Backblaze سماعه. وهو ليس مشفّراً من طرف إلى طرف: مفتاحه لدى خادمنا، وهو يفكّ تشفيره ليُسمعه من يحق له سماعه. ولا نحوّل كلامك إلى نص، ولا نفحص محتوى التسجيل آلياً.

**من يسمع الرسائل الصوتية:** يسمعها من أرسلتها إليه: صديقك، أو أعضاء المجموعة الحاليون الذين يرون رسالتها. ومن غادر المجموعة أو أُزيل منها لا يستطيع سماعها من التطبيق. ولا يسمح التطبيق بإعادة توجيهها، لكنه لا يمنع من يسمعها من تسجيلها بجهاز آخر. الرسائل الصوتية في المجموعات مغلقة حتى يفتحها القائد للمشرفين أو للجميع. ولا تسمع إدارة متين إلا رسالة صوتية أُبلغ عنها. وفي إشعار الهاتف لا يصل التسجيل.

**إيقاف الرسائل الصوتية:** يمكنك من ملف صديقك في الشات اختيار "لا أستقبل رسائل صوتية من هذا الصديق". إذا حاول أن يرسل إليك رسالة صوتية يخبره التطبيق بأنك لا تستقبلها، وتصل رسائله النصية كالمعتاد. وتستطيع الإدارة إيقاف الصور والرسائل الصوتية معاً في حساب خالف الشروط. ويتوقف إرسالهما تلقائياً إذا أبلغ لاعبان مختلفان عن الحساب بسبب "خطر على طفل". وإذا وجدت الإدارة أن المخالفة صحيحة يستمر الإيقاف حتى ترفعه.

**الإبلاغ عن رسالة صوتية:** نحفظ مع البلاغ نسخة مشفّرة من الرسالة الصوتية المُبلَّغ عنها وحدها. لا يسمعها إلا المؤسس ومن له صلاحية البلاغات من مساعدي المؤسس، ويُسجَّل كل استماع في سجل نشاط المشرفين. ويستطيعون حذفها، فتختفي عند الجميع وتظهر مكانها عبارة "تم حذف الرسالة الصوتية"، وتبقى نسخة البلاغ. وفي بلاغ المجموعة تظهر الرسائل الصوتية القريبة بكلمة "رسالة صوتية" فقط. وإذا كان فيها استغلال لطفل فقد نبلغ الجهات المختصة ونعطيها ما يلزم من بيانات.

### الميكروفون (تعديل)

**الميكروفون (Microphone):** نطلبه لأمرين فقط، وكلاهما اختياري:
- **التحدي الصوتي:** لمطابقة تلاوتك للآيات عبر خدمة التعرف على الكلام في جهازك أو متصفحك، وقد تعالج هذه الخدمة الصوت عبر خوادم Google بحسب جهازك. في هذا التحدي نحن لا نسجّل صوتك ولا نخزّنه ولا يصل إلى خوادمنا.
- **الرسائل الصوتية في الشات والمجموعات:** نسجّل ما تقوله من ضغط زر التسجيل حتى إيقافه، ونحفظه إذا أرسلته. وما تحذفه قبل الإرسال لا يصل إلينا.

### Backblaze (تعديل)

**Backblaze B2**: لحفظ صور الشات ورسائله الصوتية، ويشفّرها خادمنا قبل وصولها إليه.

### حذف الحساب (إضافة وتعديل)

تُضاف بعد جملة مهلة الأيام الثلاثة: قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة.

وبدل جملة "وعند حذف الحساب تُحذف قائمة الحظر...":

وعند حذف الحساب تُحذف قائمة الحظر الخاصة بك والبلاغات المقدَّمة عنك، ما عدا بلاغات المجموعات والدليل المذكور في الفقرة التالية، ويُحذف معرّفك من البلاغات التي أرسلتها.

**ما قد يبقى بعد حذف الحساب لسلامة الأطفال:** إذا حُذف حساب عليه بلاغ "خطر على طفل" عن صورة أو رسالة صوتية، ولم تجد الإدارة أن البلاغ غير صحيح، تبقى النسخة المشفّرة المُبلَّغ عنها سنة على الأكثر من تاريخ البلاغ، ثم تُحذف تلقائياً. نحفظ معها رقم الحساب واسم المستخدم وقت البلاغ، وتاريخ الرسالة والبلاغ، وقرار الإدارة، ولا نحفظ معها شيئاً آخر من الحساب. لا يفتحها إلا المؤسس، ويُسجَّل كل فتح.

### مدد الحفظ (إضافة وتعديل)

**مدة حفظ الرسائل الصوتية وحذفها:** لا تظهر الرسالة الصوتية بعد 60 يوماً من إرسالها، ثم يُحذف ملفها في التنظيف اليومي. وإذا حُذفت عند الطرفين أو عند الجميع، أو حُذفت مجموعتها، تختفي فوراً ويُحذف ملفها في التنظيف اليومي بعد 72 ساعة، لاستعماله فقط إن أُبلغ عنها. وإذا أخفاها الطرفان في المحادثة الخاصة يُحذف ملفها في التنظيف اليومي التالي. وعند الحذف النهائي لحسابك تُحذف رسائلك الصوتية ونسخها المحفوظة مع البلاغات، ما عدا دليل "خطر على طفل" المذكور في حذف الحساب. أما رسائل من غادر مجموعة أو أُزيل منها فتبقى لأعضائها حتى تنتهي مدتها. وإذا تعذر حذف ملف نعيد المحاولة في التنظيف التالي. ويُحذف العدد اليومي بعد 60 يوماً.

**مدة حفظ نسخ الصور والرسائل الصوتية المُبلَّغ عنها:** تُحذف النسخة بعد 6 أشهر من مراجعة البلاغ. وإذا كان البلاغ "خطر على طفل" ووجدت الإدارة أن المخالفة صحيحة تبقى سنة من تاريخ البلاغ، سواء بقي الحساب أم حُذف. وفي كل الأحوال لا تبقى النسخة أكثر من نحو 400 يوم من وقت البلاغ.

وتُحذف من فقرة "مدة حفظ الصور" جملة "وتُحذف نسخة الصورة المُبلَّغ عنها بعد 6 أشهر..."، ويُزاد بعد "ونسخها المحفوظة مع البلاغات": "ما عدا دليل "خطر على طفل" المذكور في حذف الحساب".

وفي "مدة حفظ البلاغات عن الرسائل" و"مدة حفظ بلاغات المجموعات" تصير الجملة عن النسخ: تُحذف بعد 6 أشهر من المراجعة، ما عدا نسخة "خطر على طفل" الموضحة أعلاه.

### الأطفال والعمر (تعديل)

كل "الشات والمجموعات والصور" في القسم تصير "الشات والمجموعات والصور والرسائل الصوتية". وتصير جملة النوع: "وهي نصية، ومعها الصور والرسائل الصوتية بين الأصدقاء وداخل المجموعات إذا كانت متاحة". وجملة الفلتر: "ولا يفحص الصور ولا الرسائل الصوتية". وجملة الأهل: "لإيقاف المراسلة أو المجموعات أو الصور أو الرسائل الصوتية".

## 2. صفحة حذف الحساب (`public/delete-account.html`)

جملة "قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة" موجودة فيها من قبل. يتغير هذا:

- في الجدول: **القراءة والشات:** ختمتك، ومحادثاتك مع أصدقائك بما فيها من صور ورسائل صوتية، ورسائلك في المجموعات وصورها وأصواتها، ووقت آخر ظهورك.
- فقرة جديدة بعد الجدول: **ما قد يبقى لسلامة الأطفال:** إذا كان على الحساب بلاغ "خطر على طفل" عن صورة أو رسالة صوتية، ولم تجد الإدارة أن البلاغ غير صحيح، تبقى نسخة مشفّرة منها سنة على الأكثر من تاريخ البلاغ، ومعها رقم الحساب واسم المستخدم والتواريخ وقرار الإدارة. لا يفتحها إلا المؤسس، ثم تُحذف تلقائياً.

## 3. الدليل داخل التطبيق

### دليل متين شات: "الرسائل الصوتية" (`matinChat.ts`)

- اضغط مطولاً على زر الميكروفون بجانب مكان الكتابة وتكلم، ثم ارفع إصبعك. استمع إلى الرسالة، ثم أرسلها أو احذفها.
- مدة الرسالة من ثانية إلى 60 ثانية. وتستطيع إرسال 25 رسالة صوتية في اليوم، بعد يوم من إنشاء حسابك.
- لا تقل في الرسالة عنوانك أو مدرستك أو رقم هاتفك، ولا تسجّل صوت شخص آخر دون موافقته.
- لا يمكن إعادة توجيه الرسالة الصوتية، ولا تظهر بعد 60 يوماً من إرسالها.
- لإيقاف الرسائل الصوتية من صديق: افتح معلومات المحادثة وفعّل «لا أستقبل رسائل صوتية من هذا الصديق». تبقى رسائله النصية تصلك.
- رسالة صوتية مسيئة: اضغط عليها مطولاً ثم «إبلاغ عن الرسالة الصوتية». تسمعها الإدارة وحدها، ولا يعرف صاحبها أنك أبلغت.

### دليل متين شات ودليل المجموعات: "الرسائل الصوتية في المجموعة" (`matinChat.ts` و`GroupGuide.tsx`)

- الرسائل الصوتية مغلقة في كل مجموعة حتى يفتحها القائد من إعدادات المجموعة، للمشرفين فقط أو للجميع. وإذا أغلقها تبقى الرسائل السابقة.
- يسمع رسالتك كل الأعضاء، ومنهم من ليس صديقك. ومن غادر المجموعة أو أُزيل منها لا يسمعها.
- للمجموعة 30 رسالة صوتية في اليوم من كل الأعضاء. ويسري عليها الوضع البطيء مثل الرسائل النصية.
- رسالة صوتية مسيئة: اضغط عليها مطولاً ثم "إبلاغ عن الرسالة الصوتية". قد تحذفها الإدارة فتظهر مكانها "تم حذف الرسالة الصوتية".

### دليل الحساب: حذف الحساب

- قد يتأخر الحذف النهائي حتى 30 يوماً لأسباب تتعلق بالسلامة. وقد تبقى نسخة من صورة أو رسالة صوتية عليها بلاغ «خطر على طفل» سنة على الأكثر من تاريخ البلاغ، ويفتحها المؤسس وحده.

### سؤال العمر (`AgeGate.tsx`، وجملته في الدليل)

- نسألك مرة واحدة قبل الشات والمجموعات والصور والرسائل الصوتية. نحفظ جوابك، ولا يتغير بعد ذلك إلا من الإدارة. ولا نطلب تاريخ ميلادك.
- وفي رسالتي الإغلاق: "الشات والمجموعات والصور والرسائل الصوتية غير متاحة لحسابك".

## 4. English part of the policy and the deletion page

- **Voice Messages:** If voice messages are available in the app, you can send one of up to 60 seconds to a friend or a group. The microphone works only when you press the record button, and the message is sent only when you press send. We keep the recording, its length and the shape of its wave, its sender, who it was sent to, its time and size, and the number of voice messages you send and open each day. Our server removes hidden data from the file. It encrypts the recording before it is stored at Backblaze, so Backblaze cannot hear it. It is not end-to-end encrypted: the key is held by our server, which decrypts it for those allowed to hear it. We do not turn your speech into text and do not check the recording automatically.
- **Who Hears Voice Messages:** Those you sent it to: your friend, or the current members of the group who can see its message. Whoever left the group or was removed cannot hear it in the app. The app does not allow it to be forwarded, but it does not stop someone who hears it from recording it with another device. Voice messages in groups are closed until the leader opens them for the group's admins or for everyone. The admins of Mateen hear only a voice message that was reported. The recording is not in the phone notification.
- **Stopping Voice Messages:** From your friend's profile in the chat you can choose to receive no voice messages from that friend. If they try to send you one, the app tells them that you do not receive them, and their text messages reach you as usual. The admins can stop images and voice messages together for an account that broke the terms. Sending both also stops automatically when two different players report the account for "danger to a child". If the admins find that the violation is true, it stays stopped until they lift it.
- **Reporting a Voice Message:** With the report we keep an encrypted copy of the reported voice message alone. Only the founder and the co-founders allowed to handle reports can hear it, and each hearing is recorded in the admin activity log. They can delete it: it disappears for everyone, the words "voice message deleted" take its place, and the copy of the report stays. In a group report, nearby voice messages appear as the words "voice message" only. If it exploits a child, we may report it to the authorities and give them the data needed.
- **Microphone:** We ask for it for two things only, both optional. *Voice Challenge:* to match your recitation using the speech recognition service of your device or browser, which may process the audio through Google servers depending on your device; in this challenge we do not record or store your voice, and it does not reach our servers. *Voice messages in chats and groups:* we record what you say from pressing the record button until you stop it, and keep it if you send it. What you delete before sending never reaches us.
- **Backblaze B2:** Storing the images and voice messages of the chat, which our server encrypts before they reach it.
- **Account deletion:** The final deletion may take up to 30 days for safety reasons. When an account is deleted, its block list and the reports about it are deleted, except group reports and the evidence described next, and its ID is removed from the reports it sent.
- **What May Stay to Protect Children:** If an account is deleted while it has a report of "danger to a child" about an image or a voice message, and the admins did not find the report untrue, the encrypted copy that was reported stays for one year at most from the date of the report, and is then deleted automatically. With it we keep the account's number and its username at the time of the report, the dates of the message and the report, and the decision of the admins, and nothing else of the account. Only the founder can open it, and each opening is recorded.
- **How Long Voice Messages Are Kept:** A voice message is no longer shown 60 days after it was sent, and its file is then deleted in the daily cleanup. If it is deleted for both or for everyone, or its group is deleted, it disappears at once and its file is deleted in the daily cleanup after 72 hours, to be used only if it is reported. If both sides of a private chat hid it, its file is deleted in the next daily cleanup. When your account is finally deleted, your voice messages and their copies kept with reports are deleted, except the evidence described above. The voice messages of someone who left a group or was removed stay for its members until their time ends. If a file could not be deleted we try again in the next cleanup. The daily count is deleted after 60 days.
- **How Long Reported Images and Voice Messages Are Kept:** The copy is deleted 6 months after the report is reviewed. If the report was "danger to a child" and the admins found the violation true, it stays one year from the date of the report, whether the account stays or is deleted. In every case the copy does not stay more than about 400 days from the time of the report.
- **Children and age:** "the chat, the groups and the images" becomes "the chat, the groups, the images and the voice messages" throughout.
- **Deletion page:** its chats include their images and voice messages, followed by the paragraph "What May Stay to Protect Children".
