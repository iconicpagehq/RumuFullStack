import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import toast from 'react-hot-toast'
import { ArrowLeftIcon } from '@heroicons/react/20/solid'
import { realtorApi } from '@/api/realtor'
import { PageHeader } from '@/components/shared/PageHeader'
import { ErrorState } from '@/components/shared/ErrorState'
import { Alert } from '@/components/ui/Alert'
import { Button } from '@/components/ui/Button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card'
import { FormField, Input, Select } from '@/components/ui/Input'
import { PageLoader } from '@/components/ui/Spinner'
import { LEAD_SOURCE_OPTIONS, LEAD_STATUSES } from '@/utils/constants'
import { applyServerErrors, getErrorMessage } from '@/utils/errors'
import { titleCase } from '@/utils/formatters'
import { leadSchema } from '@/utils/validators'
import { useAuthStore } from '@/stores/authStore'

const todayDateString = () => new Date().toISOString().slice(0, 10)

export const LeadFormPage = () => {
  const { id: campaignId, leadId } = useParams()
  const isEdit = Boolean(leadId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((state) => state.user)
  const [generalError, setGeneralError] = useState('')

  const { data: lead, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['realtor', 'lead', leadId],
    queryFn: async () => {
      const response = await realtorApi.leads.get(leadId)
      return response.data?.data
    },
    enabled: isEdit,
    retry: false,
  })

  const { data: employees = [] } = useQuery({
    queryKey: ['realtor', 'employees'],
    queryFn: async () => {
      const response = await realtorApi.employees()
      return response.data?.data || []
    },
  })

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(leadSchema),
    defaultValues: {
      name: '',
      phone: '',
      alternate_phone: '',
      whatsapp_number: '',
      email: '',
      source: '',
      lead_date: todayDateString(),
      assigned_to: '',
      company: '',
      status: 'new',
      note: '',
      custom_fields: {},
    },
  })

  useEffect(() => {
    if (isEdit && lead) {
      reset({
        name: lead.name || '',
        phone: lead.phone || '',
        alternate_phone: lead.alternate_phone || lead.custom_fields?.alternate_phone || '',
        whatsapp_number: lead.whatsapp_number || lead.custom_fields?.whatsapp_number || '',
        email: lead.email || '',
        source: lead.source || lead.lead_source || lead.custom_fields?.lead_source || '',
        lead_date: lead.lead_date || lead.custom_fields?.lead_date || (lead.created_at ? lead.created_at.slice(0, 10) : todayDateString()),
        assigned_to: lead.assigned_to ? String(lead.assigned_to) : '',
        company: lead.company || '',
        status: lead.status || 'new',
        note: '',
        custom_fields: { ...lead.custom_fields, whatsapp_opt_in: lead.custom_fields?.whatsapp_opt_in === true },
      })
    } else if (!isEdit) {
      if (currentUser?.id) {
        setValue('assigned_to', String(currentUser.id))
      }
      setValue('lead_date', todayDateString())
    }
  }, [lead, isEdit, currentUser, reset, setValue])

  // If employees loaded and assigned_to is still empty, default to current user or first employee
  useEffect(() => {
    if (!isEdit && employees.length > 0) {
      const matched = currentUser?.id && employees.some((e) => e.id === currentUser.id)
      if (matched) {
        setValue('assigned_to', String(currentUser.id))
      } else if (employees[0]?.id) {
        setValue('assigned_to', String(employees[0].id))
      }
    }
  }, [employees, isEdit, currentUser, setValue])

  const mutation = useMutation({
    mutationFn: (payload) =>
      isEdit ? realtorApi.leads.update(leadId, payload) : realtorApi.leads.create(campaignId, payload),
    onSuccess: (response) => {
      toast.success(isEdit ? 'Lead updated' : 'Lead added')
      queryClient.invalidateQueries({ queryKey: ['realtor', 'campaign', campaignId] })
      queryClient.invalidateQueries({ queryKey: ['realtor', 'lead', leadId] })
      queryClient.invalidateQueries({ queryKey: ['realtor', 'dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['realtor', 'customers'] })
      const saved = response.data?.data
      navigate(saved?.id ? `/realtor/campaigns/${campaignId}/leads/${saved.id}` : `/realtor/campaigns/${campaignId}`)
    },
    onError: (err) => {
      if (
        !applyServerErrors(err, setError, [
          'name',
          'phone',
          'alternate_phone',
          'whatsapp_number',
          'email',
          'source',
          'lead_source',
          'lead_date',
          'assigned_to',
          'company',
          'status',
          'note',
        ])
      ) {
        const errorDetails = err?.response?.data?.errors
          ? Object.values(err.response.data.errors).flat().join(' ')
          : null
        setGeneralError(errorDetails || getErrorMessage(err, 'Could not save the lead.'))
      }
    },
  })

  const onSubmit = (values) => {
    setGeneralError('')
    const customFields = Object.fromEntries(
      Object.entries(values.custom_fields || {}).filter(
        ([, value]) => value !== '' && value !== null && value !== undefined,
      ),
    )

    if (values.alternate_phone) customFields.alternate_phone = values.alternate_phone
    if (values.whatsapp_number) customFields.whatsapp_number = values.whatsapp_number
    if (values.lead_date) customFields.lead_date = values.lead_date
    if (values.source) customFields.lead_source = values.source

    const payload = {
      name: values.name.trim(),
      phone: values.phone.trim(),
      alternate_phone: values.alternate_phone ? values.alternate_phone.trim() : null,
      whatsapp_number: values.whatsapp_number ? values.whatsapp_number.trim() : null,
      email: values.email ? values.email.trim() : null,
      source: values.source,
      lead_date: values.lead_date || todayDateString(),
      assigned_to: Number(values.assigned_to) || currentUser?.id,
      company: values.company ? values.company.trim() : null,
      status: values.status || 'new',
      custom_fields: customFields,
    }

    if (!isEdit && values.note) payload.note = values.note.trim()

    mutation.mutate(payload)
  }

  if (isEdit && isLoading) return <PageLoader />
  if (isEdit && isError) return <ErrorState error={error} onRetry={refetch} />

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Campaigns', to: '/realtor/campaigns' },
          { label: 'Campaign', to: `/realtor/campaigns/${campaignId}` },
          { label: isEdit ? lead?.name || 'Edit lead' : 'New lead' },
        ]}
        title={isEdit ? 'Edit lead' : 'Add a lead'}
        description={
          isEdit
            ? 'Update lead details, assigned representative, and source information.'
            : 'Capture a lead and assign it immediately to your sales team.'
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {generalError && (
          <Alert variant="danger" onDismiss={() => setGeneralError('')}>
            {generalError}
          </Alert>
        )}

        {/* 1. Basic Lead Information */}
        <Card className="border border-slate-200/80 shadow-sm">
          <CardHeader className="border-b border-slate-100 bg-slate-50/50 pb-4">
            <div>
              <CardTitle className="text-base font-semibold text-slate-900">
                1. Basic Lead Information
              </CardTitle>
              <CardDescription className="text-xs text-slate-500">
                Primary contact details, acquisition channel, and internal employee assignment
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid gap-5 pt-5 sm:grid-cols-2">
            {/* Customer Name (Required) */}
            <FormField label="Customer Name" htmlFor="lead-name" required error={errors.name?.message}>
              <Input
                id="lead-name"
                placeholder="Enter customer full name"
                invalid={Boolean(errors.name)}
                {...register('name')}
              />
            </FormField>

            {/* Mobile Number (Required) */}
            <FormField label="Mobile Number" htmlFor="lead-phone" required error={errors.phone?.message}>
              <Input
                id="lead-phone"
                type="tel"
                placeholder="+91 98765 43210"
                invalid={Boolean(errors.phone)}
                {...register('phone')}
              />
            </FormField>

            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" {...register('custom_fields.whatsapp_opt_in')} />
              Customer agreed to receive WhatsApp flat enquiries at the mobile number above
            </label>

            {/* Alternate Mobile Number (Optional) */}
            <FormField label="Alternate Mobile Number" htmlFor="lead-alt-phone" error={errors.alternate_phone?.message}>
              <Input
                id="lead-alt-phone"
                type="tel"
                placeholder="Optional secondary phone"
                invalid={Boolean(errors.alternate_phone)}
                {...register('alternate_phone')}
              />
            </FormField>

            {/* WhatsApp Number (Optional) */}
            <FormField label="WhatsApp Number" htmlFor="lead-whatsapp" error={errors.whatsapp_number?.message}>
              <Input
                id="lead-whatsapp"
                type="tel"
                placeholder="Optional WhatsApp number"
                invalid={Boolean(errors.whatsapp_number)}
                {...register('whatsapp_number')}
              />
            </FormField>

            {/* Email Address (Optional) */}
            <FormField label="Email Address" htmlFor="lead-email" error={errors.email?.message}>
              <Input
                id="lead-email"
                type="email"
                placeholder="customer@example.com"
                invalid={Boolean(errors.email)}
                {...register('email')}
              />
            </FormField>

            {/* Lead Source (Dropdown, Required) */}
            <FormField label="Lead Source" htmlFor="lead-source" required error={errors.source?.message}>
              <Select id="lead-source" invalid={Boolean(errors.source)} {...register('source')}>
                <option value="">Select Lead Source</option>
                {LEAD_SOURCE_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </Select>
            </FormField>

            {/* Lead Date (Date, Auto) */}
            <FormField label="Lead Date" htmlFor="lead-date" hint="Auto-filled with today's date">
              <Input
                id="lead-date"
                type="date"
                {...register('lead_date')}
              />
            </FormField>

            {/* Assigned Employee (Dropdown, Required) */}
            <FormField label="Assigned Employee" htmlFor="lead-assigned-to" required error={errors.assigned_to?.message}>
              <Select id="lead-assigned-to" invalid={Boolean(errors.assigned_to)} {...register('assigned_to')}>
                <option value="">Select Assigned Employee</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={String(emp.id)}>
                    {emp.name} {emp.role ? `· ${titleCase(emp.role)}` : ''}
                  </option>
                ))}
              </Select>
            </FormField>

            {/* Pipeline Stage */}
            <FormField label="Pipeline Stage" htmlFor="lead-status" error={errors.status?.message}>
              <Select id="lead-status" invalid={Boolean(errors.status)} {...register('status')}>
                {LEAD_STATUSES.map((status) => (
                  <option key={status.value} value={status.value}>
                    {status.label}
                  </option>
                ))}
              </Select>
            </FormField>

            {/* Company / Organisation */}
            <FormField label="Company" htmlFor="lead-company" error={errors.company?.message}>
              <Input
                id="lead-company"
                placeholder="Optional company or employer name"
                invalid={Boolean(errors.company)}
                {...register('company')}
              />
            </FormField>

            {/* Initial Note (on create only) */}
            {!isEdit && (
              <div className="sm:col-span-2">
                <FormField label="Initial Note" htmlFor="lead-note" error={errors.note?.message}>
                  <Input
                    id="lead-note"
                    placeholder="Optional notes or context for your team regarding this lead"
                    invalid={Boolean(errors.note)}
                    {...register('note')}
                  />
                </FormField>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(`/realtor/campaigns/${campaignId}`)}
            disabled={mutation.isPending}
          >
            <ArrowLeftIcon className="h-4 w-4" />
            Cancel
          </Button>
          <Button type="submit" loading={mutation.isPending} className="px-5">
            {isEdit ? 'Save changes' : 'Add lead'}
          </Button>
        </div>
      </form>
    </div>
  )
}
